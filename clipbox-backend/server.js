import express from "express";
import multer from "multer";
import path from "path";
import os from "os";
import fs from "fs";
import child_process from "child_process";
import util from "util";

import { config } from "dotenv";

import { nanoid } from "nanoid";

// load env vars from .env if it exists
config();

function ensureFolderExists(name) {
    const folderPath = path.join(process.cwd(), name);
    if(!fs.existsSync(folderPath)) {
        console.log("Creating folder: " + name + " because it did not exist.");
        fs.mkdirSync(folderPath);
    }
}

ensureFolderExists("uploads");
ensureFolderExists("outputs");

const SERVER_ORIGIN = process.env.SERVER_ORIGIN || "http://0.0.0.0:3000";

const app = express();

const upload = multer({ dest: "uploads/", limits: {
    files: 1,
    fileSize: parseInt(process.env.MAX_FILE_SIZE || "750") * 1024 * 1024, // 750 MB for now. TODO: move to env variable
} });

app.set("view engine", "ejs");

function getStaticPath(filepath) {
    // yes this is not proper way to do things in express
    return path.join(process.cwd(), "static", filepath);
}

const validChars = new Set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_");
function checkIsValidSlug(slug) {
    for(let char of slug) {
        if(!validChars.has(char)) {
            return false;
        }
    }
    return true;
}

app.get("/", (req, res) => {
    res.render("index", {
        isPasswordProtected: process.env.PASSWORD ? true : false
    })
});

app.use("/", express.static("static")); // 404 makes it go to the other handlers anyways);
app.use("/", express.static("custom"));
const execFileAsync = util.promisify(child_process.execFile);

export async function ffprobe(filePath) {
    // get and parse a json object of video info from ffprobe
    const output = await execFileAsync(process.env.FFPROBE_BIN || "ffprobe", [
        // https://stackoverflow.com/questions/7708373/get-ffmpeg-information-in-friendly-way
        "-v", "quiet", // dont want other non json stuff in your stdout.
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        filePath
    ]);
    return JSON.parse(output.stdout);
}

app.post("/upload", upload.single("video"), async (req, res) => {
    // req.body contains all the non-file form fields.

    // if password configured abort if wrong password.
    if(process.env.PASSWORD) {
        if(req.body.password !== process.env.PASSWORD) {
            res.status(401).send("Incorrect password.");
            return;
        }
    } 
    
    console.log("New video uploaded...", req.file.path);
    // we need to respond here.
    // to make this work without js we're going to like abuse streaming html so we write some html and the browser will display it but we don't close the connection.
    // see https://dev.to/devsmitra/streaming-html-the-performance-hack-nobody-talks-about-222k
    // we will write non-html aka text/plain so line breaks work easily without having to spam <br />
    res.writeHead(200, "", {
        // these headers are required to stop "lag" for 5 secs while the browser tries to figure out.
        "content-type": "text/plain; charset=utf-8",
        "x-content-type-options": "nosniff" // do not let any other alt content type interpetations. the browser MUST look at this like a text file?
    })
    res.write("video uploaded...processing will begin shortly.\n");

    
    // gen video id or use custom slug.
    const vid = req.body.customSlug || nanoid();
    if(await checkVideoID(vid)) {
        res.write("ERROR: video id already exists. please try again with a different custom slug.\n");
        res.end();
    }
    if(!checkIsValidSlug(vid)) {
        res.write("ERROR: invalid custom slug. please use only alphanumeric characters, hyphens, and underscores.\n");
        res.end();
    }

    const videoDest = path.join(process.cwd(), "outputs", vid);
    const videoSize = req.file.size;
    await fs.promises.mkdir(videoDest);

    // generate delete secret
    const deleteSecret = nanoid();
    // we just yeet video metadata in the video dir
    await fs.promises.writeFile(path.join(videoDest, "video_meta.json"), JSON.stringify({
        deleteSecret,
        size: videoSize,
        uploadTime: Date.now(),
        id: vid
    }));

    res.write("If at any point you want to delete the video you just uploaded, please save the following link:\n");
    res.write(`${SERVER_ORIGIN}/watch/${vid}/delete/${deleteSecret}/\n`);

    // handle the file.
    // it turns out fluent-ffmpeg died a year ago and i didn't notice so we're going to have raw ffmpeg this.

    const videoData = await ffprobe(req.file.path);
    await fs.promises.writeFile("debug.json", JSON.stringify(videoData, null, 4));

    const formatData = videoData.format;
    if(!formatData) {
        res.write("could not get video format data. is your video valid?\n");
        res.end();
        return;
    }

    const durationSecs = parseFloat(formatData.duration);
    const bitrateMbps = parseFloat(formatData.bit_rate) / (1024 * 1024); // in mbps

    res.write(`video duration: ${durationSecs} seconds bitrate: ${bitrateMbps} mbps\n`);

    // we reencode the file and use the hls container which splits chunks of the video into ts files (not to be confused with TypeScript, common misconception)
    // this is useful because on mobile data you don't want to buffer the whole 3 minutes of some video.
    const hlsProcess = child_process.spawn(process.env.FFMPEG_BIN || "ffmpeg", [
        "-i", req.file.path,
        // strip meta
        "-map_metadata", "-1",
        "-c:v", "libx264", // use h264 codec (kinda old but highly compatible)
        "-pix_fmt", "yuv420p", // ensure not obscure pixel format. this forces 4:2:0 but surely no one is uploading 4:4:4 so this is largely useless.
        "-preset", "veryfast", // TODO: allow customizing this,
        "-tune", "film",
        "-c:a", "aac", // use aac codec for audio
        "-b:a", "128k",
        // https://www.mux.com/articles/how-to-convert-mp4-to-hls-format-with-ffmpeg-a-step-by-step-guide
        "-f", "mp4",
        // optimize video: I believe this moves the moov atom earlier which is useful when ot all of the video is downloaded.
        "-movflags", "+faststart",
        "-progress", "pipe:1", // https://ffmpeg.org/ffmpeg.html#:~:text=%2Dprogress%20url%20(global) recv progress info in stdout.
        "-threads", process.env.FFMPEG_THREADS || "2", // to save all my laptop cpu cores from being used up.
        path.join(videoDest, "video.mp4")
    ]);

    // for debug, we show less technical info to the end user.
    /*hlsProcess.stdout.pipe(res, {
        end: false
    });*/

    const startMs = Date.now();

    hlsProcess.stdout.on("data", (data) => {
        // console.log(JSON.stringify(data.toString("utf8")));
        let parsed = {};
        // parsed prop=nunber progress reports from ffmpeg
        for(let line of data.toString("utf8").split("\n")) {
            if(line.length == 0) continue;
            const split = line.split("=");
            
            if(split.length !== 2) {
                console.warn("malformed progress line: " + line);
            } else {
                parsed[split[0]] = split[1];
            }
        }
        // IMPORTANT: the ms here stands for microseconds NOT milliseconds and is misleading.
        if(parsed.out_time_ms) {
            const outTimeMs = parseInt(parsed.out_time_ms);
            const progress = outTimeMs / (durationSecs * 1000 * 1000);
            const elapsedTime = (Date.now() - startMs) / 1000;
            const etaRemainingSeconds = (elapsedTime / progress) - elapsedTime;
            const etaString = `${Math.floor(etaRemainingSeconds / 60)}m ${Math.floor(etaRemainingSeconds % 60)}s`;
            res.write(`processing progress: ${Math.ceil(progress * 100)}% (ETA: ${etaString})\n`);
        }
    });

    hlsProcess.stderr.pipe(process.stderr); // see ffmpeg progress in console for debug.
    hlsProcess.on("exit", (code) => {
        if(code != 0) {
            console.error("ffmpeg exited with code " + code);
            res.write("something went wrong and we werne't able to process your video. please try again perhaps?\n");
        } else {
            res.write("video processed successfully!\n");
            res.write(`your video can be played at ${SERVER_ORIGIN}/watch/${vid}\n`);
            res.write(`direct link is: ${SERVER_ORIGIN}/video/raw/${vid}.mp4\n`);
        }
        res.write(`encoding process exited with code ${code}\n`);
        res.end();
    });
    
});

async function checkVideoID(id) {
    if(!id) return false;
    try {
        const videoMetaPath = path.join(process.cwd(), "outputs", id, "video_meta.json");
        await fs.promises.access(videoMetaPath, fs.constants.R_OK);
        return true;
    } catch (ex) {
        return false;
    }
}

app.get("/upload", (req, res) => {
    // doesn't accept GET requests
    res.redirect("/");
});

// old endpoint for when I impled this with hls
// app.use("/videos", express.static("outputs"));
app.get("/video/raw/:id.mp4", async (req, res) => {
    const vid = req.params.id;
    const videoPath = path.join(process.cwd(), "outputs", vid, "video.mp4");
    if(await checkVideoID(vid)) {
        res.sendFile(videoPath);
    } else {
        res.status(404).send("Video not found.");
    }
});

app.get("/watch/:id/video.mp4", async (req, res) => {
    const vid = req.params.id;
    res.redirect(`/video/raw/${vid}.mp4`);
});

app.get("/watch/:id", async (req, res, next) => {
    console.log("watch request for id: " + req.params.id);
    if(!(await checkVideoID(req.params.id))) {
        res.status(404).send("Video not found.");
        return;
    }
    const videoMeta = JSON.parse(await fs.promises.readFile(path.join(process.cwd(), "outputs", req.params.id, "video_meta.json"), "utf8"));
    // Render the watch page
    res.render("watch", {
        videoID: req.params.id,
        origin: SERVER_ORIGIN,
        videoMeta: videoMeta,
        // this is kinda troll because it depends on the server timezone.
        // TODO: allow setting via env variable.
        uploadTimeStr: (new Date(videoMeta.uploadTime)).toString()
    });
});

app.get("/watch/:id/delete/:secret", async (req, res) => {
    if(!(await checkVideoID(req.params.id))) {
        res.status(404).send("Video not found.");
        return;
    }
    res.render("delete", {
        videoID: req.params.id,
        deleteSecret: req.params.secret
    });
});

app.post("/watch/:id/delete/:secret", async (req, res) => {
    const vid = req.params.id;
    const videoMetaPath = path.join(process.cwd(), "outputs", vid, "video_meta.json");
    const deleteSecret = req.params.secret;
    // check secret
    try {
        const videoMeta = JSON.parse(await fs.promises.readFile(videoMetaPath, "utf8"));
        if(videoMeta.deleteSecret !== deleteSecret) {
            res.status(401).send("Incorrect delete secret.");
            return;
        }

        // commence deletion
        await fs.promises.rm(path.join(process.cwd(), "outputs", vid), { recursive: true, force: true });
        res.send("Video deleted from system successfully. This video will no longer be viewable.");
        console.log(`Video ${vid} deleted from system.`);
    } catch (ex) {
        res.status(404).send("Video not found.");
        return;
    }
});

// for future password check qol
app.post("/password-check", (req, res) => {
    if(process.env.PASSWORD) {
        if(req.body.password === process.env.PASSWORD) {
            res.status(200).send("Password is correct.");
        } else {
            res.status(401).send("Incorrect password.");
        }
    } else {
        res.status(200).send("No password required.");
    }
});

const listenPort = parseInt(process.env.PORT || 3000); // tech parseInt will be happy to take an int alr so this sketchy type situation is OK!
app.listen(
    listenPort, () => {
        console.log("Server is running. http://0.0.0.0:" + listenPort + " or origin: " + SERVER_ORIGIN);
    }   
)
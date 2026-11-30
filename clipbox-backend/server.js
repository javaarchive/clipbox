import express from "express";
import multer from "multer";
import path from "path";
import os from "os";
import fs from "os";

import { nanoid } from "nanoid";

function ensureFolderExists(name) {
    const folderPath = path.join(process.cwd(), name);
    if(!fs.existsSync(folderPath)) {
        console.log("Creating folder: " + name + " because it did not exist.");
        fs.mkdirSync(folderPath);
    }
}

ensureFolderExists("uploads");
ensureFolderExists("outputs");

const app = express();
const upload = multer({ dest: "uploads/", limits: {
    files: 1,
    fileSize: 750 * 1024 * 1024, // 750 MB for now. TODO: move to env variable
} });

function getStaticPath(filepath) {
    // yes this is not proper way to do things in express
    return path.join(process.cwd(), "static", filepath);
}

app.get("/", (req, res) => {
    res.sendFile(
        getStaticPath("index.html")
    );
});

app.use("/", express.static(getStaticPath("."))); // 404 makes it go to the other handlers anyways);

app.post("/upload", upload.single("video"), async (req, res) => {
    // req.body contains all the non-file form fields.

    // if password configured abort if wrong password.
    if(process.env.PASSWORD) {
        if(req.body.password !== process.env.PASSWORD) {
            res.status(401).send("Incorrect password.");
            return;
        }
    } 
    
    console.log("New video uploaded...");
    // we need to respond here.
    // to make this work without js we're going to like abuse streaming html so we write some html and the browser will display it but we don't close the connection.
    // see https://dev.to/devsmitra/streaming-html-the-performance-hack-nobody-talks-about-222k
    res.write("<p>video uploaded...processing will begin shortly.</p>");

    // gen video id
    const vid = nanoid();
    const videoDest = path.join(process.cwd(), "outputs", vid);

    // handle the file.
    
});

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

    res.end();
});

const listenPort = parseInt(process.env.PORT || 3000); // tech parseInt will be happy to take an int alr so this sketchy type situation is OK!
app.listen(
    listenPort, () => {
        console.log("Server is running. http://0.0.0.0:" + listenPort);
    }   
)
# clipbox

the "*oops I speedran the project last minute and lost points*" edition of my final cs 193 project is a server to handle serving my large media files to friend's on social media.

## The Problem

> the video files on my phone is too powerful for social media platforms due to large file size

## How It Works

it's a [ffmpeg](https://www.ffmpeg.org/) website wrapper

![System diagram](arch_diagram.drawio.png)

## Tech Stack

- **Language:** JavaScript
- **Libraries:** express, prob fluent ffmpeg, frontend undecided
- **External tools:** ffmpeg

## Setup

Step-by-step: how does someone who just cloned your repo get it
running?

```bash
git clone https://github.com/javaarchive/clipbox
cd clipbox
cd clipbox-backend
npm install
```

for now there's not much point putting a sep folder for the frontend, so I'm just going to like yoink html files in some folder.

additionally you need ffmpeg installed and on your `PATH`, you should be able to find out for your OS, typically `ffmpeg` in a package manager should do the trick.

## Usage

```bash
npm run start
```

## Roadmap (v2.0+)

- [ ] enhance browser support (cough safari)
- [ ] customisable urls

## Author

if you're reading this surely you know how to go the owner of the repo's profile page? if not [here you go](https://github.com/javaarchive)

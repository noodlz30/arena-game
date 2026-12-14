# The Arena — Multiplayer Website

This is a real-time multiplayer website. Players join the same hosted server using a four-digit party code. Each person uses their own phone or computer and receives their own private decision screen.

## Run it on your computer

1. Install Node.js (LTS) from https://nodejs.org/
2. Extract this folder.
3. Open a terminal in this folder.
4. Run `npm install`
5. Run `npm start`
6. Open http://localhost:3000

For friends on different networks to join, deploy this whole folder to a Node.js hosting service that supports long-running web servers and WebSockets (for example, Render, Railway, or another Node host). Set the start command to `npm start`. Share the resulting public website address with your friends.

## How it works

- The host creates a party and receives a random four-digit code.
- Up to 24 players join with a name and optional height/weight.
- The host starts the game.
- Players receive individual turns on their own devices.
- When two players choose the same location, each gets an encounter prompt and submits a private choice. The encounter resolves once both have chosen.
- The host can adjust weather/supplies settings and end the game.

## Important

This project needs a hosted Node.js server for true cross-device multiplayer. Opening `public/index.html` directly as a file will not connect players. Party rooms are held in server memory, so they reset if the server restarts. Use a trusted host and only share party codes with people you intend to invite.

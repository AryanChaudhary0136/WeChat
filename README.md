# MyChat — Full-stack starter

A beginner-friendly real-time one-to-one chat app using HTML, CSS, JavaScript, Node.js, Express and Socket.IO.

## Requirements
- Node.js 18 or newer
- npm

## Run on your computer
1. Extract the `MyChat` folder.
2. Open a terminal inside the folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the server:
   ```bash
   npm start
   ```
5. Open http://localhost:3000
6. Create two accounts in two browser profiles/devices to test real-time chat.

## Run on a phone
You can develop using a mobile code editor that supports Node.js/npm, or use a cloud development environment that provides a terminal and port preview. Run `npm install`, then `npm start`, and open the preview URL provided by that environment.

## How it works
- `public/index.html`: page structure and sign-in screens.
- `public/style.css`: Midnight Lavender responsive design.
- `public/app.js`: browser-side login, user list, conversations and Socket.IO events.
- `server.js`: Express API, password hashing, JWT sessions, and real-time messaging.
- `data/db.json`: automatically created local data store.

## Important notes
- This is a learning/demo starter, not production-ready.
- The JSON file is suitable only for small local demos. Use PostgreSQL or MongoDB for a deployed application.
- Set a long random `JWT_SECRET` environment variable before deployment.
- Use HTTPS in production.
- Add rate limiting, input validation, account recovery, abuse reporting, and stronger session management before public launch.
- Messages are not end-to-end encrypted. Do not use this starter for sensitive conversations.
- The app currently supports text-only one-to-one messaging. Attachments, read receipts, group chats and voice/video calls are not implemented.
- Online status is maintained in server memory and resets when the server restarts.

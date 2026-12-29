// Root-level entry point for hosts that require the startup file to live next
// to package.json (for example Plesk's Node.js "Application Startup File"
// setting: use "app.js"). The actual server is src/server.js.
import './src/server.js';

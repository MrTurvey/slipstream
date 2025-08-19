const fs = require('fs');
const path = require('path');

// Validate environment before starting
function validateEnvironment() {
    const required = ['AUTH_PASS'];
    const missing = required.filter(key => !process.env[key]);
    
    if (missing.length > 0) {
        console.error('SECURITY ERROR: Missing required environment variables:', missing.join(', '));
        console.error('Please set these variables before starting the server.');
        process.exit(1);
    }
    
    // Validate file permissions
    const uploadsDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { mode: 0o755 });
    }
    
    console.log('Security validation passed. Starting server...');
}

// Set production environment
process.env.NODE_ENV = 'production';

// Validate environment
validateEnvironment();

// Start the server
require('./server.js');
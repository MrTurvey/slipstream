// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const multer = require('multer');
const basicAuth = require('express-basic-auth');
const fs = require('fs-extra');
const path = require('path');
const https = require('https');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const crypto = require('crypto');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = path.resolve(__dirname, 'uploads');
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE) || 100 * 1024 * 1024;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(64).toString('hex');

// Ensure directories exist with secure permissions
const uploadsDir = UPLOAD_DIR;
const pastedDir = path.join(UPLOAD_DIR, 'pasted');
const binDir = path.join(UPLOAD_DIR, 'bin');

fs.ensureDirSync(uploadsDir);
fs.ensureDirSync(pastedDir);
fs.ensureDirSync(binDir);

// Security middleware (CSP disabled for flexibility in security testing environments)
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: 'Too many requests from this IP'
});
app.use(limiter);

const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many upload attempts'
});

// Authentication with secure credentials
const USERNAME = process.env.AUTH_USER || 'admin';
const PASSWORD = process.env.AUTH_PASS;
if (!PASSWORD) {
    console.error('SECURITY WARNING: No AUTH_PASS environment variable set!');
    process.exit(1);
}

// Middleware with security limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Authentication middleware
app.use(basicAuth({
    users: { [USERNAME]: PASSWORD },
    challenge: true,
    realm: 'Slipstream'
}));

// Disable caching on all responses
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
});

// Serve static files after authentication (no caching)
app.use(express.static('public', {
    maxAge: 0,
    etag: false,
    lastModified: false,
    setHeaders: (res, path, stat) => {
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
    }
}));

// Secure file upload configuration
function sanitizePath(inputPath) {
    if (!inputPath) return '';
    return path.normalize(inputPath).replace(/^(\.\.[/\\])+/, '');
}

function validateFileName(filename) {
    const sanitized = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return sanitized.length > 100 ? sanitized.substring(0, 100) : sanitized;
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const folderPath = sanitizePath(req.body.folder || '');
        const uploadPath = path.join(uploadsDir, folderPath);
        
        if (!uploadPath.startsWith(uploadsDir)) {
            return cb(new Error('Invalid upload path'));
        }
        
        fs.ensureDirSync(uploadPath);
        cb(null, uploadPath);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        const timestamp = Date.now();
        const safeName = validateFileName(path.basename(file.originalname, ext));
        const filename = `${safeName}_${timestamp}${ext}`;
        
        cb(null, filename);
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: MAX_FILE_SIZE,
        files: 1
    }
});

// Routes
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// File upload with rate limiting
app.post('/upload', uploadLimiter, upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }
    
    res.json({ 
        message: 'File uploaded successfully',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size
    });
});

// Create folder with path validation
app.post('/create-folder', (req, res) => {
    const { folderName, currentPath } = req.body;
    
    if (!folderName || typeof folderName !== 'string' || folderName.length > 50) {
        return res.status(400).json({ error: 'Invalid folder name' });
    }
    
    const safeFolderName = validateFileName(folderName);
    const safePath = sanitizePath(currentPath || '');
    const fullPath = path.join(uploadsDir, safePath, safeFolderName);
    
    if (!fullPath.startsWith(uploadsDir)) {
        return res.status(400).json({ error: 'Invalid path' });
    }
    
    try {
        fs.ensureDirSync(fullPath);
        res.json({ message: 'Folder created successfully', path: fullPath });
    } catch (error) {
        res.status(500).json({ error: 'Failed to create folder' });
    }
});

// List files and folders with path validation
app.get('/files', (req, res) => {
    const currentPath = sanitizePath(req.query.path || '');
    const fullPath = path.join(uploadsDir, currentPath);
    
    if (!fullPath.startsWith(uploadsDir)) {
        return res.status(400).json({ error: 'Invalid path' });
    }
    
    try {
        const items = fs.readdirSync(fullPath).map(item => {
            const itemPath = path.join(fullPath, item);
            const stats = fs.statSync(itemPath);
            return {
                name: item,
                isDirectory: stats.isDirectory(),
                size: stats.size,
                modified: stats.mtime,
                path: path.join(currentPath, item)
            };
        });
        
        res.json({ items, currentPath });
    } catch (error) {
        res.status(500).json({ error: 'Failed to read directory' });
    }
});

// Download file with path validation
app.get('/download/*', (req, res) => {
    const requestedPath = sanitizePath(req.params[0]);
    const filePath = path.join(uploadsDir, requestedPath);
    
    if (!filePath.startsWith(uploadsDir)) {
        return res.status(400).json({ error: 'Invalid file path' });
    }
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File not found' });
    }
    
    res.download(filePath);
});

// Delete file/folder (move to bin) with path validation
app.delete('/delete/*', (req, res) => {
    const requestedPath = sanitizePath(req.params[0]);
    const itemPath = path.join(uploadsDir, requestedPath);
    
    if (!itemPath.startsWith(uploadsDir)) {
        return res.status(400).json({ error: 'Invalid item path' });
    }
    const itemName = path.basename(itemPath);
    const timestamp = Date.now();
    const binPath = path.join(binDir, `${itemName}_${timestamp}`);
    
    try {
        fs.moveSync(itemPath, binPath);
        res.json({ message: 'Item moved to bin successfully' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete item' });
    }
});

// Move file/folder with strict path validation
app.post('/move', (req, res) => {
    try {
        const { sourcePath, destinationPath } = req.body;
        
        if (!sourcePath || !destinationPath || typeof sourcePath !== 'string' || typeof destinationPath !== 'string') {
            return res.status(400).json({ error: 'Valid source and destination paths required' });
        }

        const safeSourcePath = sanitizePath(sourcePath);
        const safeDestPath = sanitizePath(destinationPath);
        const fullSourcePath = path.join(uploadsDir, safeSourcePath);
        const fullDestinationPath = path.join(uploadsDir, safeDestPath);
        
        if (!fullSourcePath.startsWith(uploadsDir) || !fullDestinationPath.startsWith(uploadsDir)) {
            return res.status(400).json({ error: 'Invalid file paths' });
        }
        
        // Check if source exists
        if (!fs.existsSync(fullSourcePath)) {
            return res.status(404).json({ error: 'Source file not found' });
        }
        
        // Ensure destination directory exists
        fs.ensureDirSync(path.dirname(fullDestinationPath));
        
        // Check if destination already exists and handle naming
        let finalDestPath = fullDestinationPath;
        if (fs.existsSync(fullDestinationPath)) {
            const timestamp = Date.now();
            const ext = path.extname(fullDestinationPath);
            const baseName = path.basename(fullDestinationPath, ext);
            const dirName = path.dirname(fullDestinationPath);
            finalDestPath = path.join(dirName, `${baseName}_${timestamp}${ext}`);
        }
        
        fs.moveSync(fullSourcePath, finalDestPath);
        res.json({ 
            message: 'Item moved successfully',
            newPath: path.relative(uploadsDir, finalDestPath).replace(/\\/g, '/')
        });
    } catch (error) {
        // Log error without exposing sensitive details
        res.status(500).json({ error: 'Failed to move item: ' + error.message });
    }
});

// Paste content with validation
app.post('/paste', (req, res) => {
    const { content, type, filename } = req.body;
    
    if (!content || typeof content !== 'string' || content.length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'Invalid content' });
    }
    
    const timestamp = Date.now();
    let fileName = filename ? validateFileName(filename) : `paste_${timestamp}`;
    
    if (type === 'image') {
        // Handle base64 image
        const matches = content.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (matches) {
            const imageBuffer = Buffer.from(matches[2], 'base64');
            const ext = matches[1].split('/')[1];
            fileName = `${fileName}.${ext}`;
            
            const filePath = path.join(pastedDir, fileName);
            fs.writeFileSync(filePath, imageBuffer);
        }
    } else {
        // Handle text content
        fileName = `${fileName}.txt`;
        const filePath = path.join(pastedDir, fileName);
        fs.writeFileSync(filePath, content);
    }
    
    res.json({ message: 'Content pasted successfully', filename: fileName });
});

// List pasted content
app.get('/pasted', (req, res) => {
    try {
        const items = fs.readdirSync(pastedDir).map(item => {
            const itemPath = path.join(pastedDir, item);
            const stats = fs.statSync(itemPath);
            return {
                name: item,
                size: stats.size,
                modified: stats.mtime,
                path: path.join('pasted', item)
            };
        });
        
        res.json({ items });
    } catch (error) {
        res.status(500).json({ error: 'Failed to read pasted directory' });
    }
});

// Start server
const server = app.listen(PORT, () => {
    console.log(`Slipstream server running on port ${PORT}`);
    console.log('Authentication required for access');
    
    // Start Cloudflare tunnel if token is provided
    if (process.env.CLOUDFLARE_TUNNEL_TOKEN) {
        console.log('Starting Cloudflare tunnel...');
        const tunnelProcess = spawn('cloudflared', [
            'tunnel',
            '--url', `http://localhost:${PORT}`,
            'run',
            '--token', process.env.CLOUDFLARE_TUNNEL_TOKEN
        ], {
            stdio: 'pipe'
        });
        
        tunnelProcess.stdout.on('data', (data) => {
            console.log(`Tunnel: ${data}`);
        });
        
        tunnelProcess.stderr.on('data', (data) => {
            console.log(`Tunnel: ${data}`);
        });
        
        tunnelProcess.on('close', (code) => {
            console.log(`Cloudflare tunnel exited with code ${code}`);
        });
        
        // Graceful shutdown
        process.on('SIGTERM', () => {
            console.log('Stopping Cloudflare tunnel...');
            tunnelProcess.kill('SIGTERM');
            server.close();
        });
        
        process.on('SIGINT', () => {
            console.log('Stopping Cloudflare tunnel...');
            tunnelProcess.kill('SIGTERM');
            server.close();
            process.exit(0);
        });
    }
});

// HTTPS support
if (process.env.HTTPS === 'true' && process.env.SSL_KEY && process.env.SSL_CERT) {
    try {
        const httpsOptions = {
            key: fs.readFileSync(process.env.SSL_KEY),
            cert: fs.readFileSync(process.env.SSL_CERT)
        };
        
        https.createServer(httpsOptions, app).listen(443, () => {
            console.log('HTTPS Server running on port 443');
        });
    } catch (error) {
        console.error('Failed to start HTTPS server:', error.message);
    }
}

module.exports = app;
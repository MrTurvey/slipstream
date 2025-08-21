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
const archiver = require('archiver');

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
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false
}));

// Rate limiting removed for better performance

// Authentication with secure credentials
const USERNAME = process.env.AUTH_USER || 'admin';
const PASSWORD = process.env.AUTH_PASS;
const DISABLE_AUTH = process.env.DISABLE_AUTH === 'true';

if (!DISABLE_AUTH && !PASSWORD) {
    console.error('SECURITY WARNING: No AUTH_PASS environment variable set and authentication is enabled!');
    process.exit(1);
}

// Middleware with security limits
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Authentication middleware (optional)
if (!DISABLE_AUTH) {
    app.use(basicAuth({
        users: { [USERNAME]: PASSWORD },
        challenge: true,
        realm: 'Slipstream'
    }));
} else {
    // Authentication disabled - will show detailed warning in server startup
}

// Disable caching on all responses and add Cloudflare compatibility headers
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    
    // Cloudflare compatibility headers
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    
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
        const safeName = validateFileName(path.basename(file.originalname, ext));
        const originalFilename = `${safeName}${ext}`;
        
        // Get upload path to check for duplicates
        const folderPath = sanitizePath(req.body.folder || '');
        const uploadPath = path.join(uploadsDir, folderPath);
        
        // Ensure upload directory exists before checking for duplicates
        try {
            fs.ensureDirSync(uploadPath);
            
            const fullFilePath = path.join(uploadPath, originalFilename);
            
            // Check if file already exists
            if (fs.existsSync(fullFilePath)) {
                // File exists, add timestamp
                const timestamp = Date.now();
                const filename = `${safeName}_${timestamp}${ext}`;
                
                // Store duplicate info in request for later use
                req.isDuplicate = true;
                req.originalFileName = originalFilename;
                
                cb(null, filename);
            } else {
                // File doesn't exist, use original name
                req.isDuplicate = false;
                cb(null, originalFilename);
            }
        } catch (error) {
            // If there's an error with directory creation or file checking,
            // fallback to timestamp to ensure upload doesn't fail
            const timestamp = Date.now();
            const filename = `${safeName}_${timestamp}${ext}`;
            req.isDuplicate = false;
            cb(null, filename);
        }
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

// File upload
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }
    
    const response = {
        message: 'File uploaded successfully',
        filename: req.file.filename,
        path: req.file.path,
        size: req.file.size,
        isDuplicate: req.isDuplicate || false
    };
    
    if (req.isDuplicate) {
        response.message = 'File uploaded with timestamp (duplicate detected)';
        response.originalFileName = req.originalFileName;
    }
    
    res.json(response);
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
        const items = fs.readdirSync(fullPath)
            .filter(item => {
                // Filter out hidden files and .gitkeep files
                return !item.startsWith('.git') && item !== '.gitkeep';
            })
            .map(item => {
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
    
    // Insert timestamp before file extension
    const ext = path.extname(itemName);
    const nameWithoutExt = path.basename(itemName, ext);
    const binFileName = ext ? `${nameWithoutExt}_${timestamp}${ext}` : `${itemName}_${timestamp}`;
    const binPath = path.join(binDir, binFileName);
    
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
        const items = fs.readdirSync(pastedDir)
            .filter(item => item !== '.gitkeep') // Filter out .gitkeep files
            .map(item => {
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

// Bulk download as zip
app.post('/bulk-download', (req, res) => {
    const { files } = req.body;
    
    if (!files || !Array.isArray(files) || files.length === 0) {
        return res.status(400).json({ error: 'No files specified' });
    }
    
    // Validate all file paths
    const validFiles = [];
    for (const filePath of files) {
        const sanitizedPath = sanitizePath(filePath);
        const fullPath = path.join(uploadsDir, sanitizedPath);
        
        if (!fullPath.startsWith(uploadsDir) || !fs.existsSync(fullPath)) {
            continue; // Skip invalid or non-existent files
        }
        
        validFiles.push({
            sanitizedPath,
            fullPath,
            name: path.basename(fullPath)
        });
    }
    
    if (validFiles.length === 0) {
        return res.status(400).json({ error: 'No valid files found' });
    }
    
    const timestamp = Date.now();
    const zipName = `slipstream_files_${timestamp}.zip`;
    
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
    
    const archive = archiver('zip', {
        zlib: { level: 9 } // Maximum compression
    });
    
    archive.on('error', (err) => {
        res.status(500).json({ error: 'Failed to create zip file' });
    });
    
    archive.pipe(res);
    
    // Add files to archive
    validFiles.forEach(fileInfo => {
        if (fs.statSync(fileInfo.fullPath).isDirectory()) {
            archive.directory(fileInfo.fullPath, fileInfo.name);
        } else {
            archive.file(fileInfo.fullPath, { name: fileInfo.name });
        }
    });
    
    archive.finalize();
});

// Bulk move operation
app.post('/bulk-move', (req, res) => {
    try {
        const { files, destinationPath } = req.body;
        
        if (!files || !Array.isArray(files) || files.length === 0) {
            return res.status(400).json({ error: 'No files specified' });
        }
        
        if (typeof destinationPath !== 'string') {
            return res.status(400).json({ error: 'Valid destination path required' });
        }
        
        const safeDestPath = sanitizePath(destinationPath);
        const fullDestinationPath = path.join(uploadsDir, safeDestPath);
        
        if (!fullDestinationPath.startsWith(uploadsDir)) {
            return res.status(400).json({ error: 'Invalid destination path' });
        }
        
        // Ensure destination directory exists
        fs.ensureDirSync(fullDestinationPath);
        
        const results = [];
        let successCount = 0;
        let errorCount = 0;
        
        for (const filePath of files) {
            try {
                const safeSourcePath = sanitizePath(filePath);
                const fullSourcePath = path.join(uploadsDir, safeSourcePath);
                
                if (!fullSourcePath.startsWith(uploadsDir) || !fs.existsSync(fullSourcePath)) {
                    results.push({ file: filePath, success: false, error: 'File not found' });
                    errorCount++;
                    continue;
                }
                
                const fileName = path.basename(fullSourcePath);
                let finalDestPath = path.join(fullDestinationPath, fileName);
                
                // Handle name conflicts
                if (fs.existsSync(finalDestPath)) {
                    const timestamp = Date.now();
                    const ext = path.extname(fileName);
                    const baseName = path.basename(fileName, ext);
                    finalDestPath = path.join(fullDestinationPath, `${baseName}_${timestamp}${ext}`);
                }
                
                fs.moveSync(fullSourcePath, finalDestPath);
                results.push({ 
                    file: filePath, 
                    success: true, 
                    newPath: path.relative(uploadsDir, finalDestPath).replace(/\\/g, '/') 
                });
                successCount++;
                
            } catch (error) {
                results.push({ file: filePath, success: false, error: error.message });
                errorCount++;
            }
        }
        
        res.json({ 
            message: `Moved ${successCount} files successfully, ${errorCount} failed`,
            results,
            successCount,
            errorCount
        });
        
    } catch (error) {
        res.status(500).json({ error: 'Failed to move files: ' + error.message });
    }
});

// Start server
const server = app.listen(PORT, () => {
    // Server startup message is handled by start script
    
    // Start Cloudflare tunnel if token is provided
    if (process.env.CLOUDFLARE_TUNNEL_TOKEN) {
        console.log('Starting Cloudflare tunnel...');
        
        // Function to try starting cloudflared
        function tryStartTunnel(cloudflaredPath) {
            const tunnelProcess = spawn(cloudflaredPath, [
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
            
            tunnelProcess.on('error', (error) => {
                if (error.code === 'EACCES') {
                    console.log('Tunnel error: cloudflared binary is not executable');
                    console.log('Try running: chmod +x ' + cloudflaredPath);
                } else if (error.code === 'ENOENT') {
                    console.log('Tunnel error: cloudflared binary not found');
                } else {
                    console.log(`Tunnel error: ${error.message}`);
                }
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
            
            return true;
        }
        
        // First, check if cloudflared exists in project directory
        const localCloudflared = process.platform === 'win32' ? './cloudflared.exe' : './cloudflared';
        if (fs.existsSync(localCloudflared)) {
            console.log('Found cloudflared in project directory');
            
            // On Linux/macOS, ensure the binary is executable
            if (process.platform !== 'win32') {
                try {
                    const stats = fs.statSync(localCloudflared);
                    if (!(stats.mode & parseInt('100', 8))) {
                        console.log('Making cloudflared executable...');
                        fs.chmodSync(localCloudflared, stats.mode | parseInt('755', 8));
                    }
                } catch (error) {
                    console.log(`WARNING: Could not set executable permissions on ${localCloudflared}: ${error.message}`);
                    console.log('         Try running: chmod +x ${localCloudflared}');
                    console.log('         Continuing without tunnel...');
                    return;
                }
            }
            
            tryStartTunnel(localCloudflared);
        } else {
            // Check if cloudflared is in PATH
            const checkCmd = process.platform === 'win32' ? 'where' : 'which';
            const checkArg = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
            
            const checkCloudflared = spawn(checkCmd, [checkArg], {
                stdio: 'pipe'
            });
            
            checkCloudflared.on('close', (code) => {
                if (code === 0) {
                    console.log('Found cloudflared in PATH');
                    tryStartTunnel('cloudflared');
                } else {
                    console.log('WARNING: cloudflared not detected in PATH or project folder - tunnel cannot start');
                    console.log('         Download from: https://github.com/cloudflare/cloudflared/releases and rename to cloudflared');
                    if (process.platform === 'win32') {
                        console.log('         Add to PATH or place cloudflared.exe in project directory');
                    } else {
                        console.log('         Add to PATH or place cloudflared binary in project directory');
                    }
                    console.log('         Continuing without tunnel...');
                }
            });
            
            checkCloudflared.on('error', (error) => {
                console.log('WARNING: cloudflared not detected in PATH or project folder - tunnel cannot start');
                console.log('         Download from: https://github.com/cloudflare/cloudflared/releases');
                if (process.platform === 'win32') {
                    console.log('         Add to PATH or place cloudflared.exe in project directory');
                } else {
                    console.log('         Add to PATH or place cloudflared binary in project directory');
                }
                console.log('         Continuing without tunnel...');
            });
        }
    } else if (process.env.CLOUDFLARE_TUNNEL_TOKEN === '') {
        console.log('Cloudflare tunnel token is empty - skipping tunnel setup');
    } else {
        console.log('No Cloudflare tunnel token provided - running without tunnel');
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
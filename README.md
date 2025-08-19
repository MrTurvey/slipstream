# 🔒 Slipstream - Secure File Transfer

A production-ready, security-hardened web application for secure file transfer during security reporting and assessments.

## ✨ Features

- **🛡️ Security First**: Rate limiting, file type restrictions, path traversal protection
- **🌐 Public Access**: Cloudflare Tunnel integration for secure remote access
- **🐳 Docker Ready**: Containerized deployment with security hardening
- **📱 Responsive**: Works on desktop and mobile devices
- **🗂️ File Management**: Upload, download, move, organize files and folders
- **📋 Clipboard Support**: Paste text and images directly from clipboard

## 🚀 Quick Start

### Option 1: Cloudflare Tunnel (Recommended for Remote Access)

```bash
# Clone the repository
git clone <repository-url>
cd slipstream

# Setup Cloudflare Tunnel (one-time setup)
chmod +x setup-cloudflare.sh
./setup-cloudflare.sh

# Set authentication password
export AUTH_PASS=your_secure_password

# Start with public access via Cloudflare
chmod +x start-cloudflare.sh
./start-cloudflare.sh
```

**Windows:**
```cmd
git clone <repository-url>
cd slipstream
setup-cloudflare.bat
set AUTH_PASS=your_secure_password
start-cloudflare.bat
```

### Option 2: Local Docker

```bash
# Set authentication password
export AUTH_PASS=your_secure_password

# Start locally
chmod +x docker-run.sh
./docker-run.sh
```

**Windows:**
```cmd
set AUTH_PASS=your_secure_password
docker-run.bat
```

### Option 3: Native Node.js

```bash
npm install
export AUTH_PASS=your_secure_password
npm start
```

## 🔐 Security Features

- **Authentication**: Environment-based credentials (server won't start without AUTH_PASS)
- **Rate Limiting**: 100 requests per 15 minutes, 10 uploads per 15 minutes
- **File Restrictions**: Only safe file types allowed (.jpg, .png, .pdf, .txt, .doc, .zip, etc.)
- **Size Limits**: 100MB max file size (configurable)
- **Path Protection**: Prevents directory traversal attacks
- **Security Headers**: Helmet.js with CSP, XSS protection, etc.
- **Container Security**: Non-root user, read-only filesystem, dropped capabilities

## 📁 File Management

- **Upload**: Drag & drop or click to upload files
- **Organize**: Create folders and move files between them
- **Preview**: View images, text files, PDFs in browser
- **Clipboard**: Paste images and text directly from clipboard
- **Download**: Individual file downloads
- **Delete**: Safe deletion (moves to bin folder)

## 🌐 Cloudflare Tunnel Benefits

- **Zero Network Configuration**: No port forwarding or firewall changes
- **SSL/TLS Encryption**: Automatic HTTPS with Cloudflare certificates
- **DDoS Protection**: Built-in Cloudflare security
- **Global CDN**: Fast access from anywhere in the world
- **Private by Default**: Your server stays private, only tunnel is exposed

## 🛠️ Configuration

### Environment Variables

```bash
AUTH_USER=admin                    # Username (default: admin)
AUTH_PASS=your_secure_password     # Password (REQUIRED)
SESSION_SECRET=random_secret       # Session encryption key
MAX_FILE_SIZE=104857600           # Max file size in bytes (100MB)
PORT=3000                         # Server port
NODE_ENV=production               # Environment mode
```

### File Type Restrictions

Default allowed extensions: `.jpg`, `.jpeg`, `.png`, `.gif`, `.pdf`, `.txt`, `.doc`, `.docx`, `.zip`, `.rar`, `.7z`

## 📊 Monitoring

### Docker Health Checks
```bash
docker-compose ps                 # Check container status
docker-compose logs -f           # View live logs
```

### Tunnel Status
```bash
cloudflared tunnel list          # List tunnels
cloudflared tunnel info          # Tunnel details
```

## 🔧 Maintenance

### Start/Stop Services
```bash
# Start
docker-compose -f docker-compose.cloudflare.yml up -d

# Stop  
docker-compose -f docker-compose.cloudflare.yml down

# Restart
docker-compose -f docker-compose.cloudflare.yml restart
```

### Update Application
```bash
git pull
docker-compose -f docker-compose.cloudflare.yml up --build -d
```

### Security Audit
```bash
npm run security-check
```

## 🚨 Troubleshooting

### Common Issues

1. **"AUTH_PASS not set"**: Set the environment variable before starting
2. **"Tunnel credentials not found"**: Run setup-cloudflare script first
3. **Upload fails**: Check file type and size restrictions
4. **Can't access via domain**: Verify DNS propagation and tunnel status

### Logs
```bash
# Application logs
docker-compose -f docker-compose.cloudflare.yml logs slipstream

# Tunnel logs  
docker-compose -f docker-compose.cloudflare.yml logs cloudflared
```

## 📝 License

This project is designed for legitimate security testing and file transfer purposes only.

## ⚠️ Security Notice

- Always use strong passwords for AUTH_PASS
- Keep your Cloudflare credentials secure
- Regularly update dependencies with `npm audit`
- Monitor logs for suspicious activity
- Use HTTPS in production environments
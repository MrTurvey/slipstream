# Security Configuration

## Critical Security Setup

1. **Environment Variables (REQUIRED)**:
   ```bash
   # Copy and configure environment file
   cp .env.example .env
   
   # Set secure credentials
   AUTH_USER=your_username
   AUTH_PASS=your_secure_password  # MUST be set or server won't start
   SESSION_SECRET=your_random_secret_here
   ```

2. **HTTPS Configuration**:
   - Set `HTTPS=true` in .env
   - Provide valid SSL certificates via `SSL_KEY` and `SSL_CERT` environment variables

3. **File Upload Restrictions**:
   - Only allows: .jpg, .jpeg, .png, .gif, .pdf, .txt, .doc, .docx, .zip, .rar, .7z
   - Maximum file size: 100MB (configurable via MAX_FILE_SIZE)
   - Path traversal protection enabled

4. **Security Features Implemented**:
   - Helmet.js security headers
   - Rate limiting (100 requests per 15 minutes, 10 uploads per 15 minutes)
   - Input validation and sanitization
   - Path traversal prevention
   - File type restrictions
   - Size limits
   - Secure authentication
   - CSRF protection via SameSite cookies
   - Content Security Policy

## Production Deployment

1. Install dependencies: `npm run build`
2. Set NODE_ENV=production
3. Configure environment variables
4. Use HTTPS in production
5. Run security audit: `npm run security-check`

## Security Headers

The application automatically sets:
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY  
- X-XSS-Protection: 1; mode=block
- Content-Security-Policy with strict directives
- HSTS (when using HTTPS)

## File Permissions

- Upload directory permissions should be 755
- Files should be 644
- No execute permissions on uploaded files
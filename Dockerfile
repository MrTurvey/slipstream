# Use official Node.js LTS image
FROM node:18-alpine

# Install cloudflared
RUN apk add --no-cache curl && \
    curl -L --output /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && \
    chmod +x /usr/local/bin/cloudflared

# Create app user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S slipstream -u 1001 -G nodejs

# Set working directory
WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force

# Copy application files  
COPY . .

# Make entrypoint script executable
RUN chmod +x docker-entrypoint.sh

# Set ownership of entire app directory and create uploads structure
RUN chown -R slipstream:nodejs /app && \
    mkdir -p uploads/pasted uploads/bin && \
    chown -R slipstream:nodejs uploads && \
    chmod -R 777 uploads

# Switch to non-root user
USER slipstream

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3000', (res) => process.exit(res.statusCode === 401 ? 0 : 1))"

# Set entrypoint
ENTRYPOINT ["./docker-entrypoint.sh"]

# Start application
CMD ["node", "server.js"]
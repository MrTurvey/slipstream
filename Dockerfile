# Use official Node.js LTS image
FROM node:18-alpine

# Create app user for security
RUN addgroup -g 1001 -S nodejs
RUN adduser -S slipstream -u 1001

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy application files
COPY . .

# Create uploads directory with correct permissions
RUN mkdir -p uploads/pasted uploads/bin && \
    chown -R slipstream:nodejs uploads && \
    chmod 755 uploads

# Remove unnecessary files
RUN rm -rf .env.example SECURITY.md

# Switch to non-root user
USER slipstream

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3000', (res) => process.exit(res.statusCode === 401 ? 0 : 1))"

# Start application
CMD ["node", "start-production.js"]
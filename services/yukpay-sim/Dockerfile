FROM node:20-alpine

WORKDIR /app

# Copy package.json & package-lock.json dulu supaya cache build lebih efisien
COPY package*.json ./

# Install dependencies (production only)
RUN npm ci --only=production

# Copy seluruh source code
COPY . .

# Set environment
ENV NODE_ENV=production

# Expose port
EXPOSE 8004

# Start service
CMD ["node", "index.js"]
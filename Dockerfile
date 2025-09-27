# Use official Node.js image
FROM node:18

# Create app directory
WORKDIR /usr/src/app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm install

# Copy the rest of your app
COPY . .

# (Optional) Generate Prisma client if using Prisma
RUN npx prisma generate

# Expose the port your API runs on
EXPOSE 4002

# Start the API
CMD [ "npm", "start" ]
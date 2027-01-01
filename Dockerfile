FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY quant/requirements.txt quant/requirements.txt
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir -r quant/requirements.txt

COPY . .
RUN npm run build

ENV NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=8080 \
  PYTHON=/opt/venv/bin/python

EXPOSE 8080

CMD ["npm", "start"]

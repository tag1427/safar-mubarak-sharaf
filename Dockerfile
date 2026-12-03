FROM python:3.12-alpine

WORKDIR /app

COPY index.html style.css app.js logo.png server.py ./

ENV PRODUCTION=1
ENV PORT=3000
ENV DATA_DIR=/data

RUN mkdir -p /data

EXPOSE 3000 80

CMD ["python3", "-u", "server.py"]

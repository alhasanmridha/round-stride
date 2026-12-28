FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 g++ default-jdk-headless kotlin \
    && rm -rf /var/lib/apt/lists/*
COPY run.py /opt/run.py
ENV HOME=/tmp
WORKDIR /tmp
USER 65534:65534
ENTRYPOINT ["python3", "-I", "/opt/run.py"]

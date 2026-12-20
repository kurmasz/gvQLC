FROM docker.io/library/node:26.13.1-trixie-slim

# unzip is needed for vscode-extension-tester to extract ChromeDriver.
# dbus-x11, otherwise apt will pull in systemd.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git \
        ca-certificates \
        unzip \
        xvfb \
        xauth \
        dbus-x11 \
        fonts-dejavu-core \
        libgtk-3-0t64 \
        libnss3 \
        libgbm1 \
        libasound2t64 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
ENV HOME=/tmp \
    NPM_CONFIG_CACHE=/workspace/.npm-cache \
    TEST_RESOURCES=/workspace/test-resources

USER node
ENTRYPOINT ["sh", "-c", "npm ci && exec \"$@\"", "--"]
CMD ["sh"]

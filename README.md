# Studio Online

One personal, self-hosted inference server for Windows and Android browsers. This repository includes its client and backend. See START-HERE.md for your platform. Deploy the server only once. GitHub hosts the source. A running server is necessary for chat and AI images.

## What runs where

| Feature | Location |
| --- | --- |
| Qwen2.5 Instruct 1.5B and 0.5B | Server CPU, downloaded on first request |
| Mini 92K practice transformer | Server CPU, weights included |
| Tiny-SD text-to-image and image-to-image | Server CPU, downloaded on first request |
| Chat history and editable preferences | Device storage, separate for each browser |
| Crop, mirror, rotate, colour and PNG export | Device, no AI required |
| Optional voice | Device or browser speech service |

There are no paid API calls or image credits. Compute, internet traffic, electricity, DNS and hosting may cost money. No provider account, free server or domain is included. Using your own 8 GB PC as a server may exhaust its memory with the larger model. For all features, plan for a persistent Linux x86-64 host with roughly 16 GB RAM, 4 CPU cores and 25 GB free disk. These are planning estimates. Generation time depends on the host. CPU images can take minutes. The server runs one job and keeps one model family loaded at a time.

## Deploy from GitHub

1. Choose one ZIP. On your PC extract it and push its contents to a private GitHub repository with Dockerfile at the repository root. Include .gitignore and .github. **Never add .env or access keys.** Review LICENSE and NOTICE.
2. On your Linux server install Python 3, Git, Docker Engine and the Docker Compose plugin. Point your own DNS name at that server. For the included HTTPS proxy the server must accept inbound TCP ports 80 and 443. Keep port 7860 on loopback. For a network-private deployment use your own VPN and HTTPS reverse proxy to the loopback port instead.
3. Clone your repository on that server. Replace OWNER and REPO below. Run setup only on the server. Enter your domain without a scheme, for example studio.example.org. It creates .env without overwriting existing settings.

```sh
git clone https://github.com/OWNER/REPO.git
cd REPO
python3 setup.py
docker compose --profile https up -d --build
docker compose ps
```

4. On the server, open .env privately and copy only the value after STUDIO_KEY=. Visit your own HTTPS URL on the phone and PC. Enter the key on the connection screen. No key goes in the URL. First try Mini, then switch to Qwen. The server downloads only the requested weights from Hugging Face and caches them in a Docker volume. Tiny-SD weights total about 1.06 GB. The first request for each model may take longer.
5. For a server-local test without a domain leave the domain blank and use `docker compose up -d --build`. Open http://127.0.0.1:7860 on that host only. A phone cannot connect to a PC using 127.0.0.1.

Only the login interface is public with the default HTTPS profile. Model endpoints require a shared high-entropy key. This is a personal installation, not a multi-user identity system. Restrict the network to authorized devices if possible. The server and its administrator can see requests. Change STUDIO_KEY to a new random 64-character hex value and recreate the service if the key leaks. Use a password manager. Do not share the key in a chat or screenshot.

## Daily use

- Qwen receives an optional memory note and up to three previous exchanges. The context is capped at 2,048 input tokens and 192 new tokens. Verify important answers. Mini uses a single question and is meant for practice.
- Create uses Tiny-SD with 18 steps. Short descriptive English prompts work best. Try “an observatory in a snowy forest, blue dusk, soft glowing windows”. Restyle uses the current photo as a starting point. It can change faces, text and geometry. Only submit images you have permission to process. The checkpoint does not include a content filter.
- Chat history is stored unencrypted in this browser, up to 25 conversations with 40 messages each. Disable history in Settings or erase chats under History. Clear the memory field separately. Lock closes the session without deleting saved records. No automatic history sync.
- Photos remain on the device until you confirm AI restyling. The client sends a resized JPEG. Prompts and photos are processed on the server. Completed results expire from its in-memory job cache after ten minutes. Download generated images before closing the page. The app does not intentionally save server-side image files. Infrastructure may have additional logs.
- Speech recognition availability varies. Browser dictation may use an external service. Leave voice off for sensitive conversations.

## Maintenance and verification

Run `python3 -m unittest discover -s tests -v` for the API tests, which simulate inference. The GitHub checks do not buy hosting or deploy models. For a private installation, monitor `docker compose logs --tail=40 studio`, check disk and RAM, and try Mini if a large model fails. The model cache survives `docker compose --profile https down`. Avoid removing the volumes unless you intend to delete cached models and certificates.

Mini is a two-block educational transformer trained on 123 prompt variants. Rebuild it on a host with the packages in requirements.txt using `python training/train.py`. Rebuild the image after changing code or weights. The optional pretrained models have their own licenses and are not retrained by this script.

"""Create a personal deployment configuration exactly once."""
from pathlib import Path
import os
import re
import secrets
path=Path(__file__).resolve().parent/'.env'
if path.exists():
    raise SystemExit('Existing .env left in place. Edit it privately if needed.')
domain=input('Your server domain, for example ai.example.com (blank for localhost): ').strip().lower()
if domain and not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}',domain):
    raise SystemExit('Enter a domain without https:// or a path.')
with os.fdopen(os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'w') as f:
    f.write('STUDIO_KEY='+secrets.token_hex(32)+'\nSTUDIO_DOMAIN='+(domain or 'localhost')+'\n')
print('Open .env privately to copy STUDIO_KEY. Never commit or share it.')
print('docker compose '+('--profile https ' if domain else '')+'up -d --build')

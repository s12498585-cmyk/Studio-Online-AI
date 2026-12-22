"""Single-user server with one inference slot and short-lived in-memory jobs."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import secrets
import threading
import time

from inference import run

ROOT=Path(__file__).parent/'public'
KEY=os.getenv('STUDIO_KEY','')
slot=threading.Lock()
jobs={}
lock=threading.Lock()
ASSETS={'/':'text/html; charset=utf-8','/style.css':'text/css','/app.js':'text/javascript',
        '/images.js':'text/javascript','/icon.png':'image/png','/manifest.webmanifest':'application/manifest+json'}


def valid(d):
    if not isinstance(d,dict) or not isinstance(d.get('prompt'),str) or not 1<=len(d['prompt'].strip())<=1200:
        return False
    if d.get('kind')=='chat':
        h=d.get('history')
        return (d.get('model') in ('mini','small','large','qwen4') and isinstance(d.get('memory'),str)
                and len(d['memory'])<=500 and isinstance(h,list) and len(h)<=6 and
                all(isinstance(t,dict) and set(t)=={'role','content'} and t['role'] in ('user','assistant')
                    and isinstance(t['content'],str) and len(t['content'])<=2500 for t in h))
    if d.get('kind')=='edit':
        return isinstance(d.get('image'),str) and 0<len(d['image'])<4500000
    return d.get('kind')=='create' and d.get('mode','quality') in ('fast','quality') and d.get('ratio') in ('1','0.75','1.5')


def worker(job,data):
    try:
        result=run(data)
    except Exception as err:
        print('Job failed:',type(err).__name__,flush=True)
        result={'error':'The server could not run the model. Check model downloads, available memory and server configuration.'}
    finally:
        with lock:
            jobs[job]=result
        slot.release()
        cleanup=threading.Timer(600,expire,args=[job])
        cleanup.daemon=True
        cleanup.start()


def expire(job):
    with lock:
        jobs.pop(job,None)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        if self.headers.get('Origin')=='https://localhost':
            self.send_header('Access-Control-Allow-Origin','https://localhost')
            self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type')
            self.send_header('Access-Control-Allow-Methods','POST, OPTIONS')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def send(self,status,data,mime='application/json'):
        if not isinstance(data,bytes):
            data=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path=self.path.split('?')[0]
        if path not in ASSETS:
            return self.send(404,{})
        name='index.html' if path=='/' else path[1:]
        return self.send(200,(ROOT/name).read_bytes(),ASSETS[path])

    def do_POST(self):
        self.connection.settimeout(30)
        if not KEY or not secrets.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+KEY).encode()):
            return self.send(401,{'error':'Check your private server key.'})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=4600000 or self.headers.get_content_type()!='application/json':
                raise ValueError()
            d=json.loads(self.rfile.read(n))
            if not isinstance(d,dict):
                raise ValueError()
        except (ValueError,RecursionError):
            return self.send(400,{'error':'Invalid request or photo too large.'})
        if self.path=='/api/check':
            return self.send(200,{'ready':True})
        if self.path=='/api/result':
            job=d.get('job')
            if not isinstance(job,str):
                return self.send(400,{})
            with lock:
                result=jobs.get(job,{'error':'Expired job. Try again.'})
            if result is None:
                return self.send(202,{'waiting':True})
            return self.send(200,result)
        if self.path!='/api/start' or not valid(d):
            return self.send(400,{'error':'Invalid input.'})
        if not slot.acquire(False):
            return self.send(409,{'error':'Your server is busy. Wait for the current generation to finish.'})
        job=secrets.token_hex(24)
        with lock:
            jobs[job]=None
        threading.Thread(target=worker,args=(job,d),daemon=True).start()
        self.send(202,{'job':job})


if __name__=='__main__':
    if len(KEY)<32 or not KEY.isascii() or not KEY.isalnum():
        raise SystemExit('Set STUDIO_KEY to at least 32 random letters and digits.')
    host=os.getenv('STUDIO_BIND','127.0.0.1')
    ThreadingHTTPServer((host,int(os.getenv('PORT','7860'))),Handler).serve_forever()

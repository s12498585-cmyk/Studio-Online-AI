import json
import threading
import time
import unittest
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from unittest.mock import patch
import server


class Tests(unittest.TestCase):
    def test_validation(self):
        self.assertFalse(server.valid({'kind':'chat','model':'other','prompt':'test'}))
        self.assertFalse(server.valid({'kind':'create','ratio':'0','prompt':'test'}))
        self.assertTrue(server.valid({'kind':'edit','image':'abcd','prompt':'test'}))

    def test_transport(self):
        key='a'*64
        with patch.object(server,'KEY',key),patch.object(server,'run',return_value={'text':'ok'}):
            with server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler) as http:
                threading.Thread(target=http.serve_forever,daemon=True).start()
                def post(path,body,token=key):
                    req=Request(f'http://127.0.0.1:{http.server_port}/api/'+path,json.dumps(body).encode(),
                        headers={'Content-Type':'application/json','Authorization':'Bearer '+token})
                    with urlopen(req,timeout=5) as r:
                        return json.load(r)
                try:
                    with self.assertRaises(HTTPError) as exc:
                        post('check',{},'wrong')
                    self.assertEqual(exc.exception.code,401)
                    self.assertTrue(post('check',{})['ready'])
                    for kind in ('chat','create','edit'):
                        data=dict(kind=kind,model='large',prompt='hi',memory='',history=[],ratio='1',image='abc')
                        job=post('start',data)
                        for _ in range(20):
                            result=post('result',job)
                            if not result.get('waiting'):
                                break
                            time.sleep(.05)
                        self.assertEqual(result,{'text':'ok'})
                finally:
                    http.shutdown()

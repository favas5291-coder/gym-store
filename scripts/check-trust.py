"""Public storefront checks only. No API, credentials, orders or redirects followed."""
import http.client
import json
import os
import socket
import ssl
import sys
import time
from html.parser import HTMLParser

SITE = "www.gymdrobe.com"
ROOT = "gymdrobe.com"
CTX = ssl.create_default_context()
CTX.minimum_version = ssl.TLSVersion.TLSv1_2

def require(condition, message):
    if not condition:
        raise ValueError(message)

class Resources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.unsafe = []
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ('src','poster','action','srcset') or (key=='href' and tag=='link'):
                if 'http://' in (value or '').lower():
                    self.unsafe.append(tag + '.' + key)

def inspect(host, secure=True, path='/'):
    started = time.monotonic()
    conn = (http.client.HTTPSConnection(host, timeout=10, context=CTX) if secure
            else http.client.HTTPConnection(host, timeout=10))
    out = dict(host=host,path=path,https=secure)
    try:
        conn.connect()
        if secure:
            cert = conn.sock.getpeercert()
            out.update(tls=conn.sock.version(),expires=cert['notAfter'],
                       issuer=dict(k for row in cert['issuer'] for k in row).get('commonName'))
            require(ssl.cert_time_to_seconds(cert['notAfter']) > time.time()+7*86400,'Certificate expires within seven days')
        conn.request('GET',path,headers={'User-Agent':'GymDrobe-Site-Health/1.0'})
        r = conn.getresponse()
        out.update(status=r.status,headersMs=round(1000*(time.monotonic()-started)))
        if not secure or host!=SITE:
            require(r.status in (301,308) and r.getheader('Location') in
                    ['https://'+name+'/' for name in ([SITE] if secure else [SITE, ROOT])],
                    'Unexpected redirect')
        else:
            require(r.status==200, 'HTTP '+str(r.status))
            data=r.read(2_000_000).decode()
            if path=='/':
                require('text/html' in r.getheader('Content-Type',''),'Expected HTML')
                require('gymdrobe' in data.lower() and 'id="app"' in data,'Missing app shell')
                out['hsts']=r.getheader('Strict-Transport-Security')
                require(out['hsts'],'Missing HSTS')
                parser=Resources()
                parser.feed(data)
                require(not parser.unsafe, 'Insecure resources '+str(parser.unsafe))
                require('gymdrobe-site-schema' in data and '"OnlineStore"' in data and '"WebSite"' in data,'Review store schema')
            else:
                require('<urlset' in data or '<sitemapindex' in data,'Expected XML sitemap')
        return out
    finally:
        conn.close()

def dns():
    return {h:sorted({v[4][0] for v in socket.getaddrinfo(h,443,type=socket.SOCK_STREAM)}) for h in [SITE,ROOT]}

def run(full):
    jobs={'Homepage':lambda:inspect(SITE)}
    if full:
        jobs.update({'DNS':dns,'Apex certificate':lambda:inspect(ROOT),
                     'HTTP www':lambda:inspect(SITE,False),'HTTP apex':lambda:inspect(ROOT,False),
                     'Sitemap':lambda:inspect(SITE,path='/sitemap.xml')})
    failed=False
    expiry = 'unknown'
    dns_state = 'pending'
    recovered = 0
    lines=['## Storefront health','',time.strftime('%Y-%m-%d %H:%M UTC',time.gmtime()),'']
    for name,job in jobs.items():
        for attempt in range(3):
            try:
                data=job()
                state='Recovered on retry' if attempt else 'Passed'
                break
            except (OSError,ValueError,http.client.HTTPException) as exc:
                state,data='Failed',str(exc)[:180]
                if attempt<2:
                    time.sleep(3*(attempt+1))
        recovered += int(state == 'Recovered on retry')
        if name == 'Homepage' and state != 'Failed':
            expiry = str(int(ssl.cert_time_to_seconds(data['expires'])))
        if name == 'DNS':
            dns_state = 'failed' if state == 'Failed' else 'ok'
        failed |= state=='Failed'
        lines.append('- '+name+' · '+state+' · '+json.dumps(data))
    report='\n'.join(lines)
    print(report)
    if os.getenv('GITHUB_OUTPUT') and full:
        with open('health-report.txt','w') as file:
            print(report,file=file)
        with open(os.environ['GITHUB_OUTPUT'],'a') as file:
            print(f"snapshot=trust-{expiry}-{dns_state}-{recovered}",file=file)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as output:
            print(report,file=output)
    return int(failed)

if __name__=='__main__':
    sys.exit(run('--full' in sys.argv))

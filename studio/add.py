"""python3 studio/add.py <id>: reels/<id>/<id>.mp4 va reels/<id>/post.json ni bot navbatiga qoralama qilib qo'shadi (git push bilan)."""
import json, re, shutil, subprocess, sys, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); i = sys.argv[1]; dry = '--dry' in sys.argv
g = lambda *a: subprocess.run(['git', *a], check=True, capture_output=True, text=True).stdout.strip()
p = json.load(open(f'reels/{i}/post.json', encoding='utf8')); f = f'reels/{i}/{i}.mp4'; tags = re.findall(r'#\w+', p['caption'])
dm = p.get('dm', ''); full = dm.replace('{link}', p['link']).replace('{kanal}', 'https://t.me/shoolimxonovSI')
bad = [m for c, m in [(not re.fullmatch(r'[a-z0-9-]{3,60}', i), 'id'), (os.path.getsize(f) > 90e6, 'video 90 MB dan katta'), (len(tags) > 5, "heshteg 5 tadan ko'p"), (len(p['caption']) > 2200, 'caption uzun'),
    (len(full.encode()) > 1000, f'DM {len(full.encode())} bayt, 1000 dan oshmasin'), (dm and '{link}' not in dm, "DM'da {link} yo'q"), (not p.get('keywords'), "kalit so'z yo'q")] if c]
if bad: sys.exit('XATO: ' + '; '.join(bad))
if dry: sys.exit('Tekshiruv OK')
g('pull', '--rebase', '--autostash'); shutil.move(f, f'videos/{i}.mp4'); g('add', '-A'); g('commit', '-m', f'video: {i}'); sha = g('rev-parse', 'HEAD')
q = [x for x in json.load(open('queue.json', encoding='utf8')) if x['id'] != i]
q.append({'id': i, 'video': f'https://raw.githubusercontent.com/tohirxon02-lab/si-reels/{sha}/videos/{i}.mp4', **{k: p.get(k, '') for k in ('caption', 'link', 'keywords', 'dm', 'topic', 'slot')}})
json.dump(q[-20:], open('queue.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1); g('add', 'queue.json'); g('commit', '-m', f'navbat: {i}'); g('push', 'origin', 'HEAD:main'); print('Navbatga qo\'shildi:', i)

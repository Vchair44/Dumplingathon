import asyncio, json, re, datetime as dt, base64, urllib.parse as up, zlib, struct, os
BASE = 'http://localhost:%s' % os.environ.get('E2E_PORT', '4173')  # parallel runs (e.g. a forked session) use different ports
def png(w, h):  # solid-colour PNG, decodable by Chromium (photo upload + served images)
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    raw = b''.join(b'\x00' + bytes([200, 120, 60]) * w for _ in range(h))
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')
IMG = png(8, 8)
P1_VISIT_PHOTO = 'bbbbbbbb-0000-0000-0000-000000000001/11111111-2222-4333-8444-555555555555.jpg'  # has a thumb
P1_ENTRY_PHOTO = 'bbbbbbbb-0000-0000-0000-000000000001/66666666-7777-4888-8999-aaaaaaaaaaaa.jpg'  # legacy: no thumb
MINE_PHOTO = 'aaaaaaaa-1111-1111-1111-111111111111/99999999-2222-4333-8444-555555551111.jpg'
NO_THUMB = {P1_ENTRY_PHOTO.replace('.jpg', '_t.jpg')}
store = {'uploads': [], 'gets': []}
async def storage(route):
    u = up.urlparse(route.request.url).path
    if route.request.method == 'POST':
        store['uploads'].append((u.split('/object/photos/')[-1], len(route.request.post_data_buffer or b'')))
        return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'Key': 'photos/x', 'Id': 'x'}))
    path = u.split('/object/public/photos/')[-1]; store['gets'].append(path)
    if path in NO_THUMB: return await route.fulfill(status=404, content_type='application/json', body='{"error":"not_found"}')
    return await route.fulfill(status=200, content_type='image/png', body=IMG)
from playwright.async_api import async_playwright
NOW = lambda: dt.datetime.now(dt.timezone.utc)
iso = lambda d: d.isoformat()
SIG = {'player_enter': {'p_nickname','p_pin','p_create'}, 'player_rename': {'p_token','p_nickname'},
       'submit_visit': {'p_token','p_client_submission_id','p_visit','p_dumplings'}, 'edit_visit': {'p_token','p_visit_id','p_visit','p_dumplings'},
       'bingo_lock_board': {'p_token','p_numbers'}, 'bingo_mark': {'p_token','p_position','p_photo_path','p_note','p_lat','p_lng','p_location','p_photo_blur','p_entry_id'},
       'bingo_edit_square': {'p_token','p_position','p_photo_path','p_note','p_photo_blur','p_entry_id'},
       'admin_replace_challenges': {'p_lines'},
       'bingo_mark_dumpling': {'p_token','p_position','p_entry_id'},
       'bingo_unmark': {'p_token','p_position'},
       'bingo_extra_mark': {'p_token','p_number','p_photo_path','p_note','p_lat','p_lng','p_location','p_photo_blur','p_entry_id'},
       'comment_add': {'p_token','p_visit_id','p_completion_id','p_body'}, 'comment_delete': {'p_token','p_comment_id'},
       'react_toggle': {'p_token','p_visit_id','p_completion_id','p_emoji'},
       'bingo_extra_edit': {'p_token','p_number','p_photo_path','p_note','p_photo_blur','p_entry_id'}, 'bingo_extra_unmark': {'p_token','p_number'}, 'get_app_state': set(), 'is_admin': set(), 'player_sign_out': {'p_token'},
       'admin_set_pin': {'p_player_id','p_pin'}, 'admin_rename_player': {'p_player_id','p_nickname'},
       'player_pin_status': {'p_token'}, 'player_change_pin': {'p_token','p_new_pin'}}
PIN = {'short': False}  # 012: does the signed-in player still have a legacy short PIN?
calls, bad = [], []
hdr = {'player': set(), 'admin': set()}
PHASE = {'p': 'player'}
DEV = {'approved': False}
TESS = 'aaaaaaaa-1111-1111-1111-111111111111'
S = {'frozen': False, 'open_at': iso(NOW() + dt.timedelta(minutes=90)), 'close_at': None, 'home_blurb': 'Hi! **Welcome** in\nPartiful: https://partiful.com/e/abc123\n\n<b>raw html</b> [bad](javascript:alert(1))', 'dumpling_rules': ['Rule *A*'], 'updated_at': iso(NOW())}
CH = [{'number': n, 'text': f'Challenge text {n}', 'active': True, 'requires_dumpling': False} for n in range(1, 65)]
players = [{'id': TESS, 'nickname': 'Tess'}] + [{'id': f'bbbbbbbb-0000-0000-0000-00000000000{i}', 'nickname': f'P{i}'} for i in range(1, 8)]
LONG = {'id': 'cccccccc-0000-0000-0000-000000000001', 'nickname': 'Bartholomew the Magnificent Dumpling Destroyer'}
players.append(LONG)
entry = lambda id_, name, cnt, fr, exc=False, ex=None: {'id': id_, 'name': name, 'count': cnt, 'final_rating': fr, 'photo_path': None, 'photo_blur': False, 'notes': None, 'extras': ex or {}, 'excluded': exc, 'replaced': False, 'created_at': iso(NOW())}
visits = [
  {'id': 'v-denied', 'player_id': TESS, 'nickname': 'OldName', 'restaurant_name': 'Gleep', 'location_text': None, 'lat': None, 'lng': None, 'notes': 'bad entry', 'photo_path': None, 'extras': {}, 'excluded': True, 'created_at': iso(NOW() - dt.timedelta(minutes=30)), 'edited_at': None,
   'dumpling_entries': [entry('e-d1', 'Mystery dumpling', 500, 5, ex={'flavor': 5, 'heat': 2})]},
  {'id': 'v-ok', 'player_id': players[1]['id'], 'nickname': 'P1', 'restaurant_name': 'Kirin', 'location_text': 'Main St', 'lat': None, 'lng': None, 'notes': None, 'photo_path': P1_VISIT_PHOTO, 'extras': {}, 'excluded': False, 'created_at': iso(NOW() - dt.timedelta(minutes=5)), 'edited_at': None,
   'dumpling_entries': [{**entry('e-1', 'Pork XLB', 10, 5, ex={'flavor': 5}), 'photo_path': P1_ENTRY_PHOTO}, entry('e-2', 'Shumai', 2, 3, exc=True)]},
  # 009: Tess's own counted (not denied) post with a blurred restaurant photo
  {'id': 'v-mine', 'player_id': TESS, 'nickname': 'Tess', 'restaurant_name': 'Blurry Place', 'location_text': None, 'lat': None, 'lng': None, 'notes': None, 'photo_path': MINE_PHOTO, 'photo_blur': True, 'extras': {}, 'excluded': False, 'created_at': iso(NOW() - dt.timedelta(minutes=20)), 'edited_at': None,
   'dumpling_entries': [{**entry('e-m1', 'Har gow', 4, 4), 'photo_path': MINE_PHOTO.replace('1111.jpg', '2222.jpg')}]},
]
for v_ in visits: v_.setdefault('photo_blur', False)
# 010: P1 back at Kirin (already 3 there) -> scores 0; appended at runtime only for the S7 check
XP_OVERRIDE = {}  # player_id -> total_dumplings, for the header progress (P1) checks
KIRIN_AGAIN = {**visits[1], 'id': 'v-again', 'photo_path': None, 'notes': None, 'dumpling_entries': [entry('e-3', 'Pork XLB', 4, 4)]}
board = None
comps = []
other_board = {'board_id': 'ob1', 'player_id': players[1]['id'], 'nickname': 'P1', 'numbers': list(range(20, 36)), 'excluded': False, 'completed': 5, 'bingos': 1, 'first_bingo_at': iso(NOW()), 'blackout_at': None, 'last_at': iso(NOW())}
oc = [{'id': 'oc1', 'board_id': 'ob1', 'player_id': players[1]['id'], 'position': 2, 'challenge_number': None, 'photo_path': None, 'photo_blur': False, 'note': 'did it', 'retracted': False, 'excluded': False, 'completed_at': iso(NOW() - dt.timedelta(minutes=1)), 'dumpling_entry_id': None, 'lat': 37.1, 'lng': -122.1, 'location_text': '9 Pier St, SF'}]
def live():
    t = lambda k: S[k] and dt.datetime.fromisoformat(S[k])
    return not S['frozen'] and (not S['open_at'] or NOW() >= t('open_at')) and (not S['close_at'] or NOW() < t('close_at'))
# 015: comments / reactions. Three comments on P1's Kirin visit (newest shown, "View all 3"), one denied (admins only).
COMMENTS = [{'id': 'cm%d' % i, 'player_id': players[1 + i]['id'], 'visit_id': 'v-ok', 'completion_id': None, 'body': b, 'excluded': False, 'deleted': False,
             'created_at': iso(NOW() - dt.timedelta(minutes=30 - i))} for i, b in enumerate(['first!', 'so jealous', 'need to go here'])]
COMMENTS.append({'id': 'cm-den', 'player_id': players[4]['id'], 'visit_id': 'v-ok', 'completion_id': None, 'body': 'rude comment', 'excluded': True, 'deleted': False, 'created_at': iso(NOW() - dt.timedelta(minutes=5))})
REACTS = [{'player_id': players[2]['id'], 'visit_id': 'v-ok', 'completion_id': None, 'emoji': 'heart', 'active': True}]
STANDINGS_EXTRA = []  # extra boards for the bingo ranking (BR1) check
LB_OVERRIDE = {}      # player_id -> leaderboard fields, for the score tiebreak (SC1) check
def standings():
    out = [other_board, {'board_id': 'lb1', 'player_id': LONG['id'], 'nickname': LONG['nickname'], 'numbers': list(range(40, 56)), 'excluded': False, 'completed': 3, 'bingos': 0, 'first_bingo_at': None, 'blackout_at': None, 'last_at': iso(NOW())}]
    out += STANDINGS_EXTRA
    if board:
        sq = [c for c in comps if c['position'] is not None and not c['retracted'] and not c['excluded']]
        ex = [c for c in comps if c['challenge_number'] is not None and not c['retracted'] and not c['excluded']]
        out.append({'board_id': board['id'], 'player_id': TESS, 'nickname': 'Tess', 'numbers': board['numbers'], 'excluded': False, 'completed': len(sq), 'bingos': 10 if len(sq) == 16 else 0,
                    'first_bingo_at': None, 'blackout_at': iso(NOW()) if len(sq) == 16 else None, 'last_at': None, 'extras': len(ex), 'extras_last_at': iso(NOW()) if ex else None})
    return [{'extras': 0, 'extras_last_at': None, **o} for o in out]
async def rest(route):
    req = route.request; u = up.urlparse(req.url)
    hdr[PHASE['p']].add(req.headers.get('x-admin-device') is not None); path = u.path.replace('/rest/v1/', ''); qs = up.parse_qs(u.query)
    single = 'vnd.pgrst.object' in (req.headers.get('accept') or '')
    def ok(b, st=200): return route.fulfill(status=st, content_type='application/json', body=json.dumps(b))
    global board
    if path.startswith('rpc/'):
        fn = path[4:]; args = json.loads(req.post_data or '{}'); calls.append((fn, args))
        if fn in SIG and set(args) != SIG[fn]: bad.append((fn, sorted(args)))
        if fn == 'get_app_state': return await ok({**S, 'live': live(), 'server_now': iso(NOW())})
        if fn == 'is_admin': return await ok(True)
        if fn == 'admin_register_device': return await ok({'admin': True, 'approved': DEV['approved'], 'code': 'AB12CD34', 'enrollment_open': False})
        if fn == 'bingo_mark':
            comps.append({'id': 'mc%d' % args['p_position'], 'board_id': 'mb1', 'player_id': TESS, 'position': args['p_position'], 'challenge_number': None, 'photo_path': args['p_photo_path'], 'photo_blur': args['p_photo_blur'], 'note': args['p_note'], 'retracted': False, 'excluded': False, 'completed_at': iso(NOW()), 'dumpling_entry_id': args['p_entry_id'], 'lat': args['p_lat'], 'lng': args['p_lng'], 'location_text': args['p_location']})
            return await ok('mc')
        if fn == 'admin_replace_challenges':   # 013 A4
            L = args['p_lines']; upd = sum(1 for c in CH if c['number'] <= len(L)); off = sum(1 for c in CH if c['number'] > len(L) and c['active'])
            for c in CH:
                if c['number'] <= len(L): c.update(text=L[c['number'] - 1], active=True)
                else: c['active'] = False
            for i in range(len(CH), len(L)): CH.append({'number': i + 1, 'text': L[i], 'active': True, 'requires_dumpling': False})
            return await ok({'updated': upd, 'added': max(0, len(L) - upd), 'deactivated': off})
        if fn == 'bingo_mark_dumpling':   # legacy (pages loaded before 013)
            comps.append({'id': 'md%d' % args['p_position'], 'board_id': 'mb1', 'player_id': TESS, 'position': args['p_position'], 'challenge_number': None, 'photo_path': None, 'photo_blur': False, 'note': None, 'retracted': False, 'excluded': False, 'completed_at': iso(NOW()), 'dumpling_entry_id': args['p_entry_id'], 'lat': None, 'lng': None, 'location_text': None})
            return await ok('md')
        if fn == 'comment_add':
            COMMENTS.append({'id': 'cm-new%d' % len(COMMENTS), 'player_id': TESS, 'visit_id': args['p_visit_id'], 'completion_id': args['p_completion_id'], 'body': args['p_body'].strip(), 'excluded': False, 'deleted': False, 'created_at': iso(NOW())})
            return await ok(COMMENTS[-1]['id'])
        if fn == 'comment_delete':
            for c in COMMENTS:
                if c['id'] == args['p_comment_id'] and c['player_id'] == TESS: c['deleted'] = True
            return await ok(None)
        if fn == 'react_toggle':
            r = next((r for r in REACTS if r['player_id'] == TESS and r['visit_id'] == args['p_visit_id'] and r['completion_id'] == args['p_completion_id'] and r['emoji'] == args['p_emoji']), None)
            if r: r['active'] = not r['active']
            else: r = {'player_id': TESS, 'visit_id': args['p_visit_id'], 'completion_id': args['p_completion_id'], 'emoji': args['p_emoji'], 'active': True}; REACTS.append(r)
            return await ok(r['active'])
        if fn == 'bingo_extra_mark':   # 014 X4
            comps.append({'id': 'mx%d' % args['p_number'], 'board_id': 'mb1', 'player_id': TESS, 'position': None, 'challenge_number': args['p_number'], 'photo_path': args['p_photo_path'], 'photo_blur': args['p_photo_blur'], 'note': args['p_note'], 'retracted': False, 'excluded': False, 'completed_at': iso(NOW()), 'dumpling_entry_id': args['p_entry_id'], 'lat': args['p_lat'], 'lng': args['p_lng'], 'location_text': args['p_location']})
            return await ok('mx')
        if fn == 'bingo_extra_edit':
            c = next(c for c in comps if c['challenge_number'] == args['p_number'])
            c.update(photo_path=args['p_photo_path'], photo_blur=args['p_photo_blur'], note=args['p_note'], dumpling_entry_id=args['p_entry_id'])
            return await ok(c['id'])
        if fn == 'bingo_extra_unmark':
            for c in comps:
                if c['challenge_number'] == args['p_number']: c['retracted'] = True
            return await ok(None)
        if fn == 'bingo_edit_square':
            c = next(c for c in comps if c['position'] == args['p_position'])
            c.update(photo_path=args['p_photo_path'], photo_blur=args['p_photo_blur'], note=args['p_note'], dumpling_entry_id=args['p_entry_id'])
            return await ok(c['id'])
        if fn == 'player_pin_status': return await ok({'ok': True, 'pin_upgrade': PIN['short']})
        if fn == 'player_change_pin':
            if not re.fullmatch(r'[0-9]{6,12}', args['p_new_pin']): return await ok({'ok': False, 'error': 'PIN must be 6–12 digits.'})
            PIN['short'] = False; return await ok({'ok': True})
        if fn == 'player_enter':
            if not args['p_create']: return await ok({'ok': False, 'status': 'new', 'nickname': args['p_nickname']})
            return await ok({'ok': True, 'status': 'created', 'token': 'tok-1', 'player_id': TESS, 'nickname': 'Tess'})
        if fn == 'bingo_lock_board':
            board = {'id': 'mb1', 'player_id': TESS, 'numbers': args['p_numbers'], 'excluded': False, 'created_at': iso(NOW())}
            return await ok([board])
        if fn in ('submit_visit', 'edit_visit'):
            if fn == 'edit_visit': visits[0]['excluded'] = False; visits[0]['edited_at'] = iso(NOW())
            return await ok('v-new' if fn == 'submit_visit' else args['p_visit_id'])
        return await ok(None)
    if req.method == 'PATCH': calls.append(('PATCH ' + path, json.loads(req.post_data))); return await ok([{'id': 'x', 'excluded': True}])
    if path == 'bingo_challenges': return await ok(CH)
    if path == 'bingo_boards':
        if 'players(' in (qs.get('select', [''])[0]):
            return await ok([{**board, 'players': {'nickname': 'Tess'}, 'bingo_completions': comps}] if board else [])
        return await ok((board if single else [board]) if board else (None if single else []))
    if path == 'bingo_completions':
        if 'board_id' in qs: return await ok(comps if qs['board_id'][0] == 'eq.mb1' else oc)
        return await ok(oc + comps)
    if path == 'bingo_standings':
        s = standings()
        if 'board_id' in qs: s = [x for x in s if x['board_id'] == qs['board_id'][0][3:]]   # honour the filter like PostgREST (maybeSingle needs <= 1 row)
        if single: return await ok(s[0] if s else None)
        return await ok(s)
    if path == 'leaderboard': return await ok([{**{'player_id': p['id'], 'nickname': p['nickname'], 'total_dumplings': XP_OVERRIDE.get(p['id'], 29 if p is LONG else 30 - i * 3), 'unique_dumplings': 1 + i % 3, 'visits': 1, 'last_counted_at': None, 'score': 11 if p is LONG else 12 - i}, **LB_OVERRIDE.get(p['id'], {})} for i, p in enumerate(players)])
    if path == 'players': return await ok(players)
    if path == 'post_comments':   # RLS (C3): deleted never; denied only for admins
        return await ok([{k: v for k, v in c.items() if k != 'deleted'} for c in COMMENTS if not c['deleted'] and (not c['excluded'] or PHASE['p'] == 'admin')])
    if path == 'post_reactions': return await ok([{k: v for k, v in r.items() if k != 'active'} for r in REACTS if r['active']])
    # 010: a visit's share of the 3-per-restaurant cap; 2nd counted visit gets 0 to exercise the 'already 3 here' chip
    if path == 'visit_scores': return await ok([{'visit_id': v['id'], 'scored': 0 if i == 1 else min(3, sum(e['count'] for e in v['dumpling_entries'] if not e['excluded']))}
                                                for i, v in enumerate(x for x in visits if not x['excluded'])])
    if path == 'site_totals': return await ok({'total_dumplings': 1234, 'eaters': 8})
    if path == 'admin_devices': return await ok([{'id': 'd1', 'key_hash': 'ab12cd34' + '0'*56, 'label': 'Mac · Chrome', 'approved': True, 'revoked': False, 'created_at': iso(NOW()), 'last_seen': None},
                                                 {'id': 'd2', 'key_hash': 'ffee0011' + '0'*56, 'label': 'iPhone · Safari', 'approved': False, 'revoked': False, 'created_at': iso(NOW()), 'last_seen': None}])
    if path == 'restaurant_visits':   # the Bingo tab loads only the player's own visits (player_id=eq.<id>)
        if 'player_id' in qs: return await ok([v for v in visits if v['player_id'] == qs['player_id'][0][3:]])
        return await ok(visits)
    return await ok([])
AUTH = []
async def auth(route):
    AUTH.append(json.loads(route.request.post_data or '{}').get('email'))
    b64 = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    exp = int(NOW().timestamp()) + 3600; tok = f"{b64({'alg':'HS256'})}.{b64({'sub':'u1','exp':exp,'role':'authenticated'})}.sig"
    await route.fulfill(status=200, content_type='application/json', body=json.dumps({'access_token': tok, 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': exp, 'refresh_token': 'r',
        'user': {'id': 'u1', 'aud': 'authenticated', 'role': 'authenticated', 'email': 'admin@dumplingathon.com', 'app_metadata': {}, 'user_metadata': {}, 'created_at': iso(NOW())}}))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844}, geolocation={'latitude': 37.7749, 'longitude': -122.4194}, permissions=['geolocation']); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        dbg = []
        async def on_console(m):
            if m.text.startswith('[dbg') and 'photo.' in m.text and len(m.args) > 1:
                try: dbg.append((m.text.split('] ')[1].split()[0], await m.args[1].json_value()))
                except Exception: pass
        pg.on('console', on_console)
        await pg.route(re.compile(r'.*/storage/v1/.*'), storage)
        await pg.route(re.compile(r'.*/rest/v1/.*'), rest); await pg.route(re.compile(r'.*/auth/v1/token.*'), auth)
        await pg.route(re.compile(r'.*/realtime/.*'), lambda r: r.abort()); await pg.route(re.compile(r'.*nominatim.*'), lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'category': 'amenity', 'name': 'Dumpling House', 'address': {'house_number': '1', 'road': 'Market St', 'city': 'San Francisco'}})))
        await pg.goto(BASE + '/'); await pg.wait_for_timeout(1200)
        print('1 frozen header:', await pg.locator('.header-count').inner_text(), '| title:', (await pg.title())[:30], '| chip:', await pg.locator('.account-chip').inner_text())
        print('  blurb link:', await pg.locator('.blurb a').first.get_attribute('href'), '| md bold:', await pg.locator('.blurb strong').inner_text(), '| line break kept:', await pg.locator('.blurb br').count() >= 1)
        print('K1 raw html rendered as element:', await pg.locator('.blurb b').count(), '| javascript: link hrefs:', [h for h in await pg.locator('.blurb a').evaluate_all('es => es.map(e => e.getAttribute("href"))') if h and h.startswith('javascript')], '| rule md:', await pg.locator('.rules em').inner_text())
        print('BR seal loaded:', await pg.locator('img.hero-seal').evaluate('i => i.complete && i.naturalWidth'), '| corners:', await pg.locator('.hero .corner').count(), '| corner mask:', 'corner.webp' in (await pg.locator('.hero .corner').first.evaluate('e => getComputedStyle(e).webkitMaskImage || getComputedStyle(e).maskImage')))
        print('   status line:', await pg.locator('.status-line').inner_text(), '| icons:', await pg.locator('link[rel=apple-touch-icon]').count(), await pg.locator('meta[property="og:image"]').count())
        print('   tabs:', await pg.locator('.tabs a').all_inner_texts(), '| hero subtitle gone:', await pg.locator('.hero-sub').count() == 0, '| hero text:', await pg.locator('.hero').inner_text())
        await pg.screenshot(path='tests/e2e/shots/home_hero.png', full_page=True)
        S['frozen'] = False; S['open_at'] = None
        await pg.goto(BASE + '/#log'); await pg.wait_for_timeout(1800)
        print('2 log prompt:', await pg.locator('text=Pick a nickname to post dumplings').count())
        # PIN1 (012): a 4-digit PIN may be tried (old accounts) but can't create a new account
        await pg.click('text=Choose nickname'); await pg.fill('#acc-nick', 'Tess'); await pg.fill('#acc-pin', '1234'); await pg.click('button:has-text("Play")'); await pg.wait_for_timeout(500)
        print('PIN1 4-digit create: warning:', await pg.locator('text=New PINs need 6–12 digits').count(), '| create disabled:', await pg.locator('button', has_text='Create "Tess"').is_disabled(),
              '| pin maxlength:', 12, '| creates sent:', len([c for c in calls if c[0] == 'player_enter' and c[1]['p_create']]))
        await pg.click('button:has-text("go back")'); await pg.fill('#acc-pin', '1234567890123'); print('PIN1 13 digits trimmed to:', len(await pg.input_value('#acc-pin')))
        await pg.fill('#acc-pin', '123456'); await pg.click('button:has-text("Play")'); await pg.wait_for_timeout(500)
        print('  confirm shown:', await pg.locator('text=Create "Tess"').count())
        await pg.click('text=Create "Tess"'); await pg.wait_for_timeout(1700)
        print('  chip after sign-in:', await pg.locator('.account-chip').inner_text())
        # PIN2 (012): a signed-in player with a legacy short PIN gets a blocking sheet on load, at phone widths
        PIN['short'] = True; await pg.set_viewport_size({'width': 320, 'height': 700}); await pg.reload(); await pg.wait_for_timeout(1200)
        sh = pg.locator('.sheet[aria-label="Pick a new PIN"]')
        print('PIN2 upgrade sheet shown:', await sh.count(), '| no close btn:', await sh.locator('button:has-text("close")').count() == 0,
              '| fits 320:', await sh.evaluate('e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }'))
        await pg.fill('#pin-new', '12345'); await pg.fill('#pin-again', '12345'); print('PIN2 5 digits -> save disabled:', await sh.locator('button[type=submit]').is_disabled())
        await pg.fill('#pin-new', '246813'); await pg.fill('#pin-again', '246812'); print('PIN2 mismatch -> disabled:', await sh.locator('button[type=submit]').is_disabled(), '| hint:', await sh.locator('text=don\'t match').count())
        await pg.screenshot(path='tests/e2e/shots/pin_upgrade_320.png')
        await pg.fill('#pin-again', '246813'); await sh.locator('button[type=submit]').click(); await pg.wait_for_timeout(500)
        print('PIN2 saved: change args:', [c[1]['p_new_pin'] for c in calls if c[0] == 'player_change_pin'], '| sheet gone:', await sh.count() == 0, '| still signed in:', await pg.locator('.account-chip').inner_text())
        await pg.set_viewport_size({'width': 390, 'height': 844})
        # F4 frozen: the form stays visible and fillable, only Submit is greyed out (checked at phone widths)
        S['frozen'] = True; await pg.reload(); await pg.wait_for_timeout(1500)
        for w in (390, 320):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.wait_for_timeout(150)
            sub = pg.locator('form button[type=submit]')
            print('F4 frozen %d: notice:' % w, await pg.locator('text=/paused|frozen/i').count() > 0, '| form visible:', await pg.locator('form').is_visible(),
                  '| inputs enabled:', await pg.locator('form input:not([type=file])').first.is_enabled(), '| submit disabled:', await sub.is_disabled(),
                  '| note:', await pg.locator('.submit-note').inner_text(), '| submit on screen:', await sub.evaluate('b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }'))
        await pg.locator('form input:not([type=file])').first.fill('Typed while frozen')
        n0 = len([c for c in calls if c[0] == 'submit_visit']); await pg.locator('form input:not([type=file])').first.press('Enter'); await pg.wait_for_timeout(300)
        print('F4 enter-key submit while frozen sent:', len([c for c in calls if c[0] == 'submit_visit']) - n0, '| value kept:', await pg.locator('form input:not([type=file])').first.input_value())
        await sub.scroll_into_view_if_needed(); await pg.screenshot(path='tests/e2e/shots/post_frozen_320.png')
        await pg.set_viewport_size({'width': 390, 'height': 844})
        S['frozen'] = False; await pg.reload(); await pg.wait_for_timeout(1500)
        print('F4 unfrozen: submit enabled:', await pg.locator('form button[type=submit]').is_enabled(), '| note gone:', await pg.locator('.submit-note').count() == 0)
        labels = await pg.locator('form .card').nth(1).locator('.field-label').all_inner_texts()
        print('  dumpling field order:', [l.split('(')[0].strip() for l in labels[:3]], '| restaurant h2 gone:', await pg.locator('form h2').count() == 0)
        print('  notes placeholder:', (await pg.locator('form .card').nth(1).locator('textarea').get_attribute('placeholder'))[:30])
        await pg.goto(BASE + '/#bingo'); await pg.wait_for_timeout(900)
        for n in ['7', '12', '33']: await pg.locator('.num', has_text=re.compile(f'^{n}$')).click()
        await pg.click('button:has-text("🎲 Random")'); await pg.wait_for_timeout(150)
        full1 = sorted(int(t) for t in await pg.locator('.num.on').all_inner_texts())
        rand_enabled = await pg.locator('button:has-text("🎲 Random")').is_enabled()
        await pg.click('button:has-text("🎲 Random")'); await pg.wait_for_timeout(150)
        full2 = sorted(int(t) for t in await pg.locator('.num.on').all_inner_texts())
        btns = pg.locator('.setup-btns button')
        print('B1 setup: buttons:', await btns.all_inner_texts(), '| all real <button>s in one row:', await btns.count() == 3 and len({round((await btns.nth(i).bounding_box())['y']) for i in range(3)}) == 1,
              '| Random enabled when full:', rand_enabled, '| re-roll changed board:', full1 != full2, len(full2))
        for w in (320,):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.wait_for_timeout(150)
            print('B1 setup %d: buttons fit:' % w, await pg.evaluate('[...document.querySelectorAll(".setup-btns button")].every(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= innerWidth)'))
            await pg.locator('.setup-btns').scroll_into_view_if_needed(); await pg.screenshot(path='tests/e2e/shots/bingo_setup_%d.png' % w)
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.click('button:has-text("✖ Clear")'); await pg.wait_for_timeout(100)
        print('B1 clear -> picks:', await pg.locator('.num.on').count())
        for n in ['7', '12', '33']: await pg.locator('.num', has_text=re.compile(f'^{n}$')).click()
        await pg.click('button:has-text("🎲 Random")'); await pg.click('button:has-text("🔀 Shuffle")'); await pg.wait_for_timeout(200)
        print('3 picks:', await pg.locator('.num.on').count(), '| hidden preview text:', await pg.locator('.sq-text').count())
        await pg.click('text=🔒 Lock in'); await pg.click('text=Tap again: lock in for good'); await pg.wait_for_timeout(1000)
        lock = [a for f, a in calls if f == 'bingo_lock_board'][-1]
        print('  lock args ok:', len(lock['p_numbers']) == 16 and len(set(lock['p_numbers'])) == 16 and {7, 12, 33} <= set(lock['p_numbers']), '| board squares w/ text:', await pg.locator('.sq-text').count())
        await pg.locator('.sq').first.click(); await pg.wait_for_timeout(300)
        print('4 square form (all optional): photo:', await pg.locator('.sheet input[type=file]').count() == 1, '| pin btn:', await pg.locator('.sheet button:has-text("Drop a pin")').count() == 1,
              '| dumpling select:', await pg.locator('.sheet select').count() == 1, '| note:', await pg.locator('.sheet textarea').count() == 1,
              '| options:', await pg.locator('.sheet select option').all_inner_texts(), '| no needs-dumpling marker:', await pg.locator('.sq-num', has_text='🥟').count() == 0)
        await pg.click('.sheet button.link:has-text("close")')
        await pg.goto(BASE + '/#log'); await pg.wait_for_timeout(800)
        print('  on post tab:', pg.url.endswith('#log'), '| form has no bingo picker:', await pg.locator('form select').count() == 0 and await pg.locator('form >> text=Counts for a bingo square').count() == 0)
        await pg.fill('#visit-restaurant_name', 'Din Tai Fung')
        card = pg.locator('form .card').nth(1)
        await card.locator('input[type=text]').first.fill('Pork XLB'); await card.locator('input[type=number]').fill('8')
        await card.locator('.rating').last.locator('button').nth(4).click()
        await card.locator('input[type=file]').set_input_files({'name': 'big.png', 'mimeType': 'image/png', 'buffer': png(2400, 1800)}); await pg.wait_for_timeout(2500)
        up_paths = [x[0] for x in store['uploads']]
        comp = next((d for e, d in dbg if e == 'photo.compressed'), {})
        print('P1 uploads:', len(up_paths), '| full+thumb pair:', any(x.endswith('_t.jpg') and x[:-6] + '.jpg' in up_paths for x in up_paths),
              '| full px:', comp.get('out', {}).get('w'), 'x', comp.get('out', {}).get('h'), '| thumb px:', comp.get('thumb', {}).get('w'), 'x', comp.get('thumb', {}).get('h'),
              '| events:', sorted({e for e, _ in dbg}))
        print('   preview is local blob:', (await card.locator('.photo-preview').get_attribute('src') or '').startswith('blob:'))
        await pg.click('button[type=submit]'); await pg.wait_for_timeout(900)
        sv = [a for f, a in calls if f == 'submit_visit'][-1]
        print('  submit args:', sv['p_visit']['restaurant_name'], 'no bingo_position sent:', 'bingo_position' not in sv['p_dumplings'][0], sv['p_dumplings'][0]['final_rating'], '| success banner:', await pg.locator('.ok-banner').count())
        print('   submitted photo_path is the full (not _t):', sv['p_dumplings'][0].get('photo_path'), sv['p_dumplings'][0].get('photo_path') in up_paths and '_t' not in sv['p_dumplings'][0].get('photo_path'))
        # 013 A1: mark a square with an optional posted dumpling + note (Tess gets a counted visit just for this block)
        TV = {**visits[1], 'id': 'v-tess', 'player_id': TESS, 'nickname': 'Tess', 'restaurant_name': 'Din Tai Fung', 'location_text': None, 'excluded': False,
              'photo_path': None, 'dumpling_entries': [entry('e-t1', 'Pork XLB', 8, 5), entry('e-t2', 'Shrimp shumai', 2, 4, exc=True), entry('e-t3', 'Extremely long dumpling name that keeps going and going', 3, 4)]}
        for e in TV['dumpling_entries']: e.setdefault('photo_blur', False)
        visits.append(TV)
        for w in (390, 320):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.goto(BASE + '/#bingo'); await pg.reload(); await pg.wait_for_timeout(1000)
            await pg.locator('.sq').first.click(); await pg.wait_for_timeout(300)
            print('A1 sheet %d: options:' % w, await pg.locator('.sheet select option').all_inner_texts(),
                  '| sheet overflow-x:', await pg.evaluate('(() => { const s = document.querySelector(".sheet"); return s.scrollWidth > s.clientWidth; })()'),
                  '| select fits:', await pg.evaluate('(() => { const e = document.querySelector(".sheet select"); return e.getBoundingClientRect().right <= document.querySelector(".sheet").getBoundingClientRect().right; })()'))
            await pg.locator('.sheet select').scroll_into_view_if_needed(); await pg.screenshot(path='tests/e2e/shots/bingo_square_%d.png' % w)
        await pg.locator('.sheet select').select_option('e-t1'); await pg.fill('#bingo-note', 'with pork')
        await pg.click('.sheet button:has-text("Mark complete")'); await pg.wait_for_timeout(900)
        bm1 = [a for f, a in calls if f == 'bingo_mark'][-1]
        print('  bingo_mark args: pos', bm1['p_position'], '| entry', bm1['p_entry_id'], '| note', bm1['p_note'], '| sheet closed:', await pg.locator('.sheet').count() == 0,
              '| square done:', 'done' in (await pg.locator('.sq').first.get_attribute('class')))
        await pg.locator('.sq').first.click(); await pg.wait_for_timeout(300)
        print('  done banner:', await pg.locator('.sheet .ok-banner').inner_text())
        await pg.click('.sheet button:has-text("✏️ Edit")'); await pg.wait_for_timeout(200)
        print('  edit form dumpling preselected:', await pg.locator('.sheet select').input_value())
        await pg.locator('.sheet select').select_option(''); await pg.click('.sheet button:has-text("Save changes")'); await pg.wait_for_timeout(900)
        es1 = [a for f, a in calls if f == 'bingo_edit_square'][-1]
        print('  edit cleared dumpling: entry', es1['p_entry_id'], '| note kept:', es1['p_note'])
        TV['dumpling_entries'][0]['excluded'] = True; next(c for c in comps if c['position'] == 0)['dumpling_entry_id'] = 'e-t1'
        await pg.reload(); await pg.wait_for_timeout(1000)
        print('A2 its dumpling denied -> square still done:', 'done' in (await pg.locator('.sq').first.get_attribute('class')))
        TV['dumpling_entries'][0]['excluded'] = False; visits.remove(TV); comps[:] = [c for c in comps if c['position'] != 0]
        await pg.set_viewport_size({'width': 390, 'height': 844})
        store['gets'].clear()
        await pg.goto(BASE + '/#board'); await pg.wait_for_timeout(1200)
        vimg = pg.locator('.post', has_text='Kirin').locator('img.feed-photo'); eimg = pg.locator('.post', has_text='Kirin').locator('.feed-entries img').first
        await vimg.scroll_into_view_if_needed(); await pg.wait_for_timeout(500)
        print('T1 visit img src thumb:', (await vimg.get_attribute('src')).endswith('_t.jpg'), '| link to full:', (await pg.locator('.post', has_text='Kirin').locator('a:has(img.feed-photo)').get_attribute('href')).endswith('5555.jpg'))
        print('   legacy entry img fell back to full:', (await eimg.get_attribute('src')).endswith('aaaa.jpg'), '| fallback event:', any(e == 'photo.thumb.fallback' for e, _ in dbg))
        print('   full-size GETs on feed load (want only the legacy one):', [g for g in store['gets'] if not g.endswith('_t.jpg')])
        print('5 tab label:', await pg.locator('.tabs a.on').inner_text(), '| href:', await pg.locator('.tabs a.on').get_attribute('href'))
        dc, bc, rc = pg.locator('.lb-card[data-board=dumplings]'), pg.locator('.lb-card[data-board=bingo]'), pg.locator('.lb-card[data-board=rank]')
        db, bb, rb = await dc.bounding_box(), await bc.bounding_box(), await rc.bounding_box()
        print('  side by side (score | rank):', abs(db['y'] - rb['y']) < 1 and db['x'] + db['width'] <= rb['x'] and rb['x'] + rb['width'] <= 390, '| widths:', round(db['width']), round(rb['width']),
              '| bingo below, full width:', bb['y'] > db['y'] + db['height'] - 1 and bb['width'] > db['width'] * 1.8, '| order:', await pg.locator('.lb-grid > .lb-card').evaluate_all('es => es.map(e => e.dataset.board)'))
        print('  collapsed rows (top3):', await dc.locator('li').count(), await bc.locator('li').count(), '| medals:', await dc.locator('.rank').all_inner_texts(), '| show all btn:', await pg.locator('text=/Show everyone/').count())
        lw = dc.locator('.who-name', has_text='Bartholomew')
        print('  long nick ellipsized:', await lw.evaluate('e => [e.scrollWidth > e.clientWidth, getComputedStyle(e).textOverflow, e.clientWidth]'),
              '| bingo long nick ellipsized:', await bc.locator('.who-name', has_text='Bartholomew').evaluate('e => e.scrollWidth > e.clientWidth'))
        await pg.screenshot(path='tests/e2e/shots/lb_collapsed.png')
        await dc.click(); await pg.wait_for_timeout(300)
        print('  expand dumplings: open:', await pg.locator('.lb-card.open').get_attribute('data-board'), '| rows:', await pg.locator('.lb-card.open .lb-rows li').count(),
              '| head:', await pg.locator('.lb-card.open .lb-th').inner_text(), '| first:', (await pg.locator('.lb-card.open .lb-rows li').first.inner_text()).replace('\n', ' '),
              '| bingo still collapsed rows:', await bc.locator('li').count(), '| full width:', round((await pg.locator('.lb-card.open').bounding_box())['width']))
        ALIGN = '''() => { const o = document.querySelector('.lb-card.open'); const h = [...o.querySelectorAll('.lb-th .num-col')].map(e => Math.round(e.getBoundingClientRect().right));
            const r = [...o.querySelectorAll('.lb-rows li')[0].querySelectorAll('.num-col')].map(e => Math.round(e.getBoundingClientRect().right));
            return {cols: [...o.querySelectorAll('.lb-th .num-col')].map(e => e.textContent), maxOff: Math.max(...h.map((x, i) => Math.abs(x - r[i]))), overflow: o.scrollWidth > o.clientWidth}; }'''
        print('M1 390 header/value alignment:', await pg.evaluate(ALIGN))
        await pg.screenshot(path='tests/e2e/shots/lb_expanded_dumplings.png')
        await pg.set_viewport_size({'width': 360, 'height': 844}); await pg.wait_for_timeout(200)
        print('M1 360 header/value alignment:', await pg.evaluate(ALIGN))
        await pg.screenshot(path='tests/e2e/shots/lb_expanded_dumplings_360.png')
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
        # RK1 rank board: Dumpling XP, highest first (titles), ties -> earlier last_counted_at.
        await rc.click(); await pg.wait_for_timeout(300)
        rk = [' '.join(x.split()) for x in await pg.locator('.lb-card.open .lb-rows li').all_inner_texts()]
        print('RK1 rank board: open:', await pg.locator('.lb-card.open').get_attribute('data-board'), '| head:', ' '.join((await pg.locator('.lb-card.open .lb-th').inner_text()).split()), '| top 4:', rk[:4])
        xs = [int(x.split()[-1]) for x in rk]
        print('RK1 XP descending:', xs == sorted(xs, reverse=True), '| rows:', len(xs), '| hint:', await pg.locator('.lb-card.open .help').inner_text())
        for w in (390, 360, 320):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.wait_for_timeout(200)
            print('RK1 %d alignment:' % w, await pg.evaluate(ALIGN), '| long title fits:', await pg.locator('.lb-card.open .lb-rows .num-col').evaluate_all('es => es.every(e => e.scrollWidth <= e.clientWidth + 1)'))
            await pg.screenshot(path='tests/e2e/shots/lb_rank_%d.png' % w)
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
        await pg.locator('.lb-card.open .lb-head').click(); await pg.wait_for_timeout(200)
        for w in (320, 700):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.wait_for_timeout(200)
            print('RK1 collapsed %d: card tops:' % w, [round((await x.bounding_box())['y']) for x in (dc, rc, bc)], '| overflow-x:', await pg.evaluate('document.documentElement.scrollWidth > innerWidth'))
            await pg.screenshot(path='tests/e2e/shots/lb_collapsed_%d.png' % w)
        # LB-W desktop: each board, opened, spans the whole grid (was: Bingo stayed one column wide on PC).
        for w in (1280, 700, 390):
            await pg.set_viewport_size({'width': w, 'height': 900}); await pg.wait_for_timeout(200)
            res = []
            for card in (dc, rc, bc):
                await card.click(); await pg.wait_for_timeout(250)
                gw = (await pg.locator('.lb-grid').bounding_box())['width']; ow = (await pg.locator('.lb-card.open').bounding_box())['width']
                res.append((await pg.locator('.lb-card.open').get_attribute('data-board'), round(ow), round(gw)))
                if w == 1280: await pg.screenshot(path='tests/e2e/shots/lb_open_%s_1280.png' % res[-1][0])
                await pg.locator('.lb-card.open .lb-head').click(); await pg.wait_for_timeout(200)
            print('LB-W %d open card full width:' % w, all(o == g for _, o, g in res), res)
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
        await dc.click(); await pg.wait_for_timeout(300)
        print('S5 score-only board: switch gone:', await pg.locator('.lb-card.open button:has-text("Most unique")').count() == 0,
              '| ranked by score:', [x.replace('\n', ' ') for x in (await pg.locator('.lb-card.open .lb-rows li').all_inner_texts())[:3]])
        # SC1 score tiebreaks: score -> XP (total eaten) -> earliest to get there (last_counted_at). Full ties share a medal.
        p2, p3, p4 = players[2]['id'], players[3]['id'], players[4]['id']
        LB_OVERRIDE.update({p2: {'score': 50, 'total_dumplings': 60, 'last_counted_at': iso(NOW() - dt.timedelta(hours=1))},
                            p3: {'score': 50, 'total_dumplings': 60, 'last_counted_at': iso(NOW() - dt.timedelta(hours=2))},
                            p4: {'score': 50, 'total_dumplings': 70, 'last_counted_at': iso(NOW())}})
        await pg.reload(); await pg.wait_for_timeout(900); await dc.click(); await pg.wait_for_timeout(300)
        print('SC1 score/XP/time order:', [' '.join(x.split()) for x in (await pg.locator('.lb-card.open .lb-rows li').all_inner_texts())[:4]])
        LB_OVERRIDE[p3]['last_counted_at'] = LB_OVERRIDE[p2]['last_counted_at']
        await pg.reload(); await pg.wait_for_timeout(900); await dc.click(); await pg.wait_for_timeout(300)
        print('SC1 full tie shares a medal:', [' '.join(x.split()) for x in (await pg.locator('.lb-card.open .lb-rows li').all_inner_texts())[:4]])
        LB_OVERRIDE.clear(); await pg.reload(); await pg.wait_for_timeout(900); await dc.click(); await pg.wait_for_timeout(300)
        # S6 level-up chip in the header at phone widths: fits, no overlap with the countdown, nothing clipped off-screen
        CHIP = '''() => { const c = document.querySelector('.account-chip').getBoundingClientRect(); const k = document.querySelector('.header-count'); const kb = k && k.getBoundingClientRect();
            return {text: document.querySelector('.account-chip').innerText.replace(/\\n/g, ' | '), w: Math.round(c.width), h: Math.round(c.height), offscreen: c.right > innerWidth || c.left < 0,
                    overlap: !!kb && c.right > kb.left && c.bottom > kb.top && kb.bottom > c.top}; }'''
        await pg.evaluate('scrollTo(0, 0)')
        for w in (390, 360, 320):
            await pg.set_viewport_size({'width': w, 'height': 844}); await pg.wait_for_timeout(150)
            print('S6 chip %d:' % w, await pg.evaluate(CHIP))
            await pg.screenshot(path='tests/e2e/shots/header_level_%d.png' % w, clip={'x': 0, 'y': 0, 'width': w, 'height': 200})
        # S6b very long nickname at 320: name ellipsizes, title + "to level up" stay visible, chip stays on screen
        sess = await pg.evaluate("localStorage.getItem('dumplingathon.session')")
        await pg.evaluate("s => { const o = JSON.parse(s); o.nickname = 'Bartholomew the Magnificent Dumpling Destroyer'; localStorage.setItem('dumplingathon.session', JSON.stringify(o)); }", sess)
        await pg.reload(); await pg.wait_for_timeout(900)
        print('S6b long nick 320:', await pg.evaluate(CHIP), '| name clipped:', await pg.locator('.account-chip .chip-name').evaluate('e => e.scrollWidth > e.clientWidth'),
              '| tier visible:', await pg.locator('.account-chip .rank-tier').evaluate('e => { const r = e.getBoundingClientRect(), c = e.closest(".account-chip").getBoundingClientRect(); return r.right <= c.right && r.width > 0; }'))
        await pg.screenshot(path='tests/e2e/shots/header_level_320_long.png', clip={'x': 0, 'y': 0, 'width': 320, 'height': 200})
        # P1 header progress within the current title (scale stays 30: top other XP is 29):
        #   2 -> Tourist, 2/3 to Novice | 4 -> Novice, 1/3 to Amateur | 23 -> Demon, 2/3 to Bottomless Pit (long text at 320, long nick)
        BAR = '''() => ({tier: document.querySelector('.account-chip .rank-tier').textContent, text: document.querySelector('.account-chip .chip-next').textContent,
            fill: Math.round(100 * document.querySelector('.account-chip .chip-bar > span').getBoundingClientRect().width / document.querySelector('.account-chip .chip-bar').getBoundingClientRect().width),
            chipOff: document.querySelector('.account-chip').getBoundingClientRect().right > innerWidth,
            total: document.querySelector('.account-chip .chip-total').textContent,
            order: [...document.querySelector('.account-chip .chip-progress').children].map(e => e.className.replace('chip-', '')).join('>'),
            line2Clipped: [...document.querySelector('.account-chip .chip-progress').children].some(e => e.getBoundingClientRect().right > document.querySelector('.account-chip').getBoundingClientRect().right + 0.5)})'''
        for xp in (2, 4, 23):
            XP_OVERRIDE[TESS] = xp; await pg.reload(); await pg.wait_for_timeout(900)
            print('P1 xp %d at 320:' % xp, await pg.evaluate(BAR))
        await pg.screenshot(path='tests/e2e/shots/header_progress_320_long.png', clip={'x': 0, 'y': 0, 'width': 320, 'height': 120})
        # P1b tightest case: long nick + long next title + closing countdown at 320 -> no overlap, chip on screen
        S['close_at'] = iso(NOW() + dt.timedelta(hours=2)); await pg.reload(); await pg.wait_for_timeout(900)
        print('P1b with countdown 320:', await pg.evaluate(CHIP), await pg.evaluate(BAR))
        await pg.screenshot(path='tests/e2e/shots/header_progress_320_countdown.png', clip={'x': 0, 'y': 0, 'width': 320, 'height': 120})
        S['close_at'] = None; XP_OVERRIDE.clear()
        await pg.evaluate("s => localStorage.setItem('dumplingathon.session', s)", sess)
        visits.append(KIRIN_AGAIN)
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.reload(); await pg.wait_for_timeout(900)
        print('S7 scored chips in feed:', await pg.locator('.scored-chip').all_inner_texts(), '| denied post has chip:', await pg.locator('.post.denied .scored-chip').count())
        await pg.locator('.scored-chip.zero').first.scroll_into_view_if_needed(); await pg.screenshot(path='tests/e2e/shots/feed_scored.png')
        visits.remove(KIRIN_AGAIN)
        await bc.click(); await pg.wait_for_timeout(300)
        print('  expand bingo (one at a time): open:', await pg.locator('.lb-card.open').count(), await pg.locator('.lb-card.open').get_attribute('data-board'),
              '| rows:', await pg.locator('.lb-card.open .lb-rows li').count(), '| sub:', await pg.locator('.lb-card.open .lb-sub').first.inner_text())
        await pg.screenshot(path='tests/e2e/shots/lb_expanded_bingo.png')
        # BR1 tiebreaks: rows (bingos) -> squares -> earliest to get there (last_at). Full ties share a medal.
        #   expect: P6 blackout (earlier) | P7 blackout (later) | P4 (2 bingos) | P2 (1 bingo, 9 sq) | P3 (1/5, earlier last_at) | P1 & P5 tied (1/5, same last_at) | 0-bingo boards
        sb = lambda pl, bid, bingos, done, last: {'board_id': bid, 'player_id': pl['id'], 'nickname': pl['nickname'], 'numbers': list(range(1, 17)), 'excluded': False,
                                                   'completed': done, 'bingos': bingos, 'first_bingo_at': last, 'blackout_at': last if done == 16 else None, 'last_at': last}
        ago = lambda h: iso(NOW() - dt.timedelta(hours=h))
        STANDINGS_EXTRA[:] = [sb(players[2], 'xb2', 1, 9, ago(5)), sb(players[3], 'xb3', 1, 5, ago(3)), sb(players[4], 'xb4', 2, 6, ago(1)),
                              sb(players[5], 'xb5', 1, 5, other_board['last_at']), sb(players[6], 'xb6', 10, 16, ago(9)), sb(players[7], 'xb7', 10, 16, ago(8))]
        await pg.reload(); await pg.wait_for_timeout(900); await bc.click(); await pg.wait_for_timeout(300)
        print('BR1 bingo order:', [' '.join(x.split()) for x in await pg.locator('.lb-card.open .lb-rows li').all_inner_texts()])
        await pg.screenshot(path='tests/e2e/shots/lb_bingo_ties.png')
        STANDINGS_EXTRA.clear(); await pg.reload(); await pg.wait_for_timeout(900); await bc.click(); await pg.wait_for_timeout(300)
        await pg.click('.lb-card.open button:has-text("less")'); await pg.wait_for_timeout(200)
        print('  collapse: open:', await pg.locator('.lb-card.open').count(), '| rows:', await dc.locator('li').count(), await bc.locator('li').count())
        await dc.click(); await pg.wait_for_timeout(200)
        await pg.locator('.lb-card.open .lb-rows li', has_text='P2').click(); await pg.wait_for_timeout(600)
        print('  expanded row -> person feed:', await pg.locator('h2.section-title').inner_text())
        await pg.click('text=← everyone'); await pg.click('.lb-card.open button:has-text("less")'); await pg.wait_for_timeout(200)
        print('  posts:', await pg.locator('.post').count(), '| denied posts:', await pg.locator('.post.denied').count(), '| retro name on denied:', await pg.locator('.post.denied .name-btn').first.inner_text(), '| gold:', await pg.locator('.final.gold').count())
        await pg.fill('.feed-filters input', 'kirin'); await pg.wait_for_timeout(200); print('  filter kirin ->', await pg.locator('.post').count())
        await pg.fill('.feed-filters input', ''); await pg.click('.feed-filters >> text=🎯 Bingo'); await pg.wait_for_timeout(200); print('  bingo-only ->', await pg.locator('.post').count())
        await pg.click('.feed-filters >> text=All')
        await pg.locator('.name-btn', has_text='P1').first.click(); await pg.wait_for_timeout(300)
        print('  person feed:', await pg.locator('h2.section-title').inner_text(), '| rank:', await pg.locator('.person-card strong').inner_text(), '| posts:', await pg.locator('.post').count())
        await pg.click('.tier-ladder summary'); await pg.wait_for_timeout(150)
        print('R1 post tier:', await pg.locator('.post .rank-tier').first.inner_text(), '| next:', await pg.locator('.tier-next').inner_text(), '| ladder:', await pg.locator('.tier-ladder li').count(), 'on:', (await pg.locator('.tier-ladder li.on').inner_text()).replace('\n', ' '))
        await pg.screenshot(path='tests/e2e/shots/rank_tiers.png', full_page=False)
        await pg.click('text=← everyone'); await pg.wait_for_timeout(200)
        await pg.screenshot(path='tests/e2e/shots/v5_feed.png', full_page=True)
        await pg.click('text=✏️ Edit & resubmit'); await pg.wait_for_timeout(500)
        print('6 edit prefilled:', await pg.locator('.sheet #visit-restaurant_name').input_value(), '|', await pg.locator('.sheet input[type=number]').input_value())
        await pg.locator('.sheet input[type=number]').fill('5'); await pg.click('.sheet button[type=submit]'); await pg.wait_for_timeout(900)
        await pg.screenshot(path='tests/e2e/shots/v5_edit.png', full_page=False)
        print('  sheet errors:', await pg.locator('.sheet .error, .sheet .error-banner').all_inner_texts())
        ev = [a for f, a in calls if f == 'edit_visit'][-1]
        print('  edit args:', ev['p_visit_id'], ev['p_dumplings'][0]['count'], ev['p_dumplings'][0]['extras'], '| replaces_entry_id (D3):', ev['p_dumplings'][0].get('replaces_entry_id'))
        await pg.locator('.lb-card[data-board=bingo]').click(); await pg.wait_for_timeout(200)
        await pg.locator('.lb-card.open .lb-rows li').first.click(); await pg.wait_for_timeout(700)
        print('7 board viewer:', await pg.locator('.sheet h2').inner_text(), await pg.locator('.sheet .sq').count())
        await pg.click('.sheet >> text=close')
        exp_total = sum(11 if p_ is LONG else 12 - i for i, p_ in enumerate(players))
        print('X1 header total = sum of SCORES:', (await pg.locator('.total-num').inner_text()).replace(',', '') == str(exp_total), '| chip (XP 30 of scale 30 -> top title):', (await pg.locator('.account-chip').inner_text()).replace('\n', ' | '),
              '| rankbar nums are XP:', (await pg.locator('.rankbar-num').all_inner_texts())[:3])
        print('F1 feed has no XP bars:', await pg.locator('.rankbar-track, .rankbar-fill, .rankbar-big').count() == 0, '| post tags (rank, eaten):',
              [t.replace('\n', ' ') for t in (await pg.locator('.post .rankbar').all_inner_texts())[:3]])
        print('9 total banner:', (await pg.locator('.total-banner').inner_text()).replace('\n', ' '), '| verb ok:', (await pg.locator('.total-banner small').inner_text()).split(' ', 1)[1] in ['devoured', 'destroyed', 'demolished', 'decimated', 'defenestrated', 'downed'], '| rank bars:', await pg.locator('.rankbar').count(), '| first rank:', await pg.locator('.rankbar-num').first.inner_text())
        await pg.goto(BASE + '/#bingo'); await pg.wait_for_timeout(1000)
        await pg.locator('.sq').nth(1).click(); await pg.wait_for_timeout(300)
        await pg.click('text=📍 Drop a pin here'); await pg.wait_for_timeout(1200)
        print('10 pin status:', await pg.locator('.sheet .help').filter(has_text='📍').first.inner_text())
        print('B3 blur toggle before photo:', await pg.locator('.sheet .blur-toggle').count())
        await pg.locator('.sheet input[type=file]').set_input_files({'name': 'b.png', 'mimeType': 'image/png', 'buffer': png(800, 600)}); await pg.wait_for_timeout(2000)
        await pg.locator('.sheet .blur-toggle input').check(); await pg.wait_for_timeout(150)
        print('   after photo + check: toggle:', await pg.locator('.sheet .blur-toggle').count(), '| preview blurred:', await pg.locator('.sheet .photo-blur img.photo-preview').count())
        await pg.click('text=Mark complete ✓'); await pg.wait_for_timeout(800)
        bm = [a for f, a in calls if f == 'bingo_mark'][-1]
        print('   bingo_mark pin:', bm['p_lat'], bm['p_lng'], bm['p_location'], '| blur:', bm['p_photo_blur'], '| photo:', bool(bm['p_photo_path']))
        await pg.goto(BASE + '/#board'); await pg.wait_for_timeout(1200)
        print('   feed pin line:', await pg.locator('.post .pin-line').first.inner_text())
        mine = pg.locator('.post', has_text='Blurry Place')
        await mine.scroll_into_view_if_needed()
        print('B1 feed blurred covers:', await mine.locator('.photo-blur').count(), '| filter:', await mine.locator('.photo-blur img.feed-photo').evaluate('e => getComputedStyle(e).filter'), '| others blurred:', await pg.locator('.post', has_text='Kirin').locator('.photo-blur').count())
        await pg.set_viewport_size({'width': 320, 'height': 700}); await mine.scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
        await mine.screenshot(path='tests/e2e/shots/blur_post_320.png')
        print('   320px: post overflow:', await mine.evaluate('e => e.scrollWidth > e.clientWidth'), '| cover fits:', await mine.locator('.photo-blur').first.evaluate('e => e.getBoundingClientRect().right <= e.closest(".post").getBoundingClientRect().right'))
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await mine.locator('.photo-blur').first.click(); await pg.wait_for_timeout(200)
        print('   tap reveals (no nav):', await mine.locator('.photo-blur').count(), '| link now:', await mine.locator('a:has(img.feed-photo)').count(), '| url still feed:', pg.url.endswith('#board'), '| reveal event:', any(e == 'photo.reveal' for e, _ in dbg))
        print('E1 edit btns: own counted post:', await mine.locator('button:has-text("✏️ Edit")').inner_text(), '| others:', await pg.locator('.post', has_text='Kirin').locator('button:has-text("✏️")').count(),
              '| my square post:', await pg.locator('.post.square').filter(has_text='Tess').locator('button:has-text("✏️ Edit")').count())
        await mine.locator('button:has-text("✏️ Edit")').click(); await pg.wait_for_timeout(500)
        print('   sheet title:', await pg.locator('.sheet h2').inner_text(), '| submit:', await pg.locator('.sheet button[type=submit]').inner_text(),
              '| blur boxes checked:', [await x.is_checked() for x in await pg.locator('.sheet .blur-toggle input').all()])
        await pg.set_viewport_size({'width': 320, 'height': 700}); await pg.locator('.sheet .blur-toggle').first.scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
        await pg.screenshot(path='tests/e2e/shots/blur_edit_sheet_320.png')
        print('   320px sheet overflow:', await pg.locator('.sheet').evaluate('e => e.scrollWidth > e.clientWidth'), '| toggle one line:', await pg.locator('.sheet .blur-toggle').first.evaluate('e => e.getBoundingClientRect().height < 40'))
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.locator('.sheet .blur-toggle input').nth(0).uncheck(); await pg.locator('.sheet .blur-toggle input').nth(1).check()
        await pg.fill('.sheet #visit-restaurant_name', 'Blurry Place 2'); await pg.click('.sheet button[type=submit]'); await pg.wait_for_timeout(900)
        ev = [a for f, a in calls if f == 'edit_visit'][-1]
        print('   edit args:', ev['p_visit_id'], ev['p_visit']['restaurant_name'], '| visit blur:', ev['p_visit'].get('photo_blur'), '| dumpling blur:', ev['p_dumplings'][0].get('photo_blur'), '| sheet closed:', await pg.locator('.sheet').count() == 0)
        await pg.screenshot(path='tests/e2e/shots/blur_edit_feed.png', full_page=False)
        await pg.locator('.post.square').filter(has_text='Tess').locator('button:has-text("✏️ Edit")').first.click(); await pg.wait_for_timeout(400)
        print('E2 feed square sheet:', await pg.locator('.sheet h2').inner_text(), '| blur checked:', await pg.locator('.sheet .blur-toggle input').is_checked())
        await pg.locator('.sheet .blur-toggle input').uncheck(); await pg.fill('.sheet textarea', 'edited note')
        await pg.click('.sheet button:has-text("Save changes")'); await pg.wait_for_timeout(900)
        es = [a for f, a in calls if f == 'bingo_edit_square'][-1]
        print('   bingo_edit_square:', es['p_position'], es['p_note'], es['p_photo_blur'], bool(es['p_photo_path']), '| sheet closed:', await pg.locator('.sheet').count() == 0,
              '| post shows note:', await pg.locator('.post.square .post-note', has_text='edited note').count())
        # SO1 (015) reactions + comments.
        await pg.goto(BASE + '/#board'); await pg.reload(); await pg.wait_for_timeout(1200)
        kirin = pg.locator('.post', has_text='ate 10 dumplings at Kirin').first if await pg.locator('.post', has_text='ate 10 dumplings at Kirin').count() else pg.locator('.post', has_text='Kirin').first
        await kirin.scroll_into_view_if_needed()
        print('SO1 kirin comments shown:', await kirin.locator('.comment').count(), '| newest:', await kirin.locator('.comment .comment-text').first.inner_text(),
              '| view all:', await kirin.locator('.more-comments').inner_text(), '| denied hidden from players:', await kirin.locator('text=rude comment').count() == 0,
              '| heart count:', await kirin.locator('.react[aria-label^="Love"] .react-n').inner_text())
        await kirin.locator('.more-comments').click(); await pg.wait_for_timeout(200)
        print('SO1 expanded:', await kirin.locator('.comment .comment-text').all_inner_texts())
        await kirin.locator('.react[aria-label^="Yum"]').click(); await pg.wait_for_timeout(800)
        rt = [a for f, a in calls if f == 'react_toggle'][-1]
        print('SO1 react args:', rt['p_visit_id'], rt['p_completion_id'], rt['p_emoji'], '| yum now on:', await kirin.locator('.react.on[aria-label^="Yum"]').count(), '| count:', await kirin.locator('.react[aria-label^="Yum"] .react-n').inner_text())
        await kirin.locator('.comment-form input').fill('  looks amazing  '); await kirin.locator('.comment-form button').click(); await pg.wait_for_timeout(800)
        ca = [a for f, a in calls if f == 'comment_add'][-1]
        print('SO1 comment args:', ca['p_visit_id'], ca['p_completion_id'], repr(ca['p_body']), '| input cleared:', await kirin.locator('.comment-form input').input_value() == '',
              '| shown:', await kirin.locator('.comment', has_text='looks amazing').count(), '| delete only on mine:', await kirin.locator('.comment-del').count())
        await kirin.locator('.comment-del').click(); await pg.wait_for_timeout(100)
        print('SO1 delete confirm:', await kirin.locator('.comment-del').inner_text(), '| calls so far:', len([1 for f, _ in calls if f == 'comment_delete']))
        await kirin.locator('.comment-del').click(); await pg.wait_for_timeout(800)
        print('SO1 deleted args ok:', [a for f, a in calls if f == 'comment_delete'][-1]['p_comment_id'].startswith('cm-new'), '| gone:', await kirin.locator('.comment', has_text='looks amazing').count() == 0)
        sqp = pg.locator('.post.square').first
        await sqp.locator('.react[aria-label^="Fire"]').click(); await pg.wait_for_timeout(800)
        rt = [a for f, a in calls if f == 'react_toggle'][-1]
        print('SO1 bingo post react: completion', rt['p_completion_id'], '| visit', rt['p_visit_id'])
        for w in (390, 320):
            await pg.set_viewport_size({'width': w, 'height': 800}); await kirin.scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
            print('SO1 %d: post overflow:' % w, await kirin.evaluate('e => e.scrollWidth > e.clientWidth'), '| page overflow-x:', await pg.evaluate('document.documentElement.scrollWidth > innerWidth'),
                  '| form fits:', await kirin.locator('.comment-form').evaluate('f => f.getBoundingClientRect().right <= f.closest(".post-body").getBoundingClientRect().right + 0.5'),
                  '| reaction rows:', await kirin.locator('.reactions').evaluate('e => new Set([...e.children].map(c => Math.round(c.getBoundingClientRect().top))).size'))
            await kirin.locator('.social').screenshot(path='tests/e2e/shots/social_%d.png' % w)
        await pg.set_viewport_size({'width': 390, 'height': 844})
        # CR1 (014) blackout -> 👑 crown + every challenge in number order; bonus challenges complete via bingo_extra_mark.
        saved = [dict(c) for c in comps]
        have = {c['position'] for c in comps if c['position'] is not None}
        for pos in range(16):
            if pos not in have: comps.append({'id': 'bk%d' % pos, 'board_id': 'mb1', 'player_id': TESS, 'position': pos, 'challenge_number': None, 'photo_path': None, 'photo_blur': False, 'note': None, 'retracted': False, 'excluded': False, 'completed_at': iso(NOW() - dt.timedelta(hours=1)), 'dumpling_entry_id': None, 'lat': None, 'lng': None, 'location_text': None})
        for c in comps: c['excluded'] = False; c['retracted'] = False
        await pg.goto(BASE + '/#bingo'); await pg.reload(); await pg.wait_for_selector('.bonus-list .bonus-row', timeout=8000); await pg.wait_for_timeout(300)
        rows = pg.locator('.bonus-list .bonus-row')
        nums = [int(t.strip('#')) for t in await pg.locator('.bonus-list .bonus-num').all_inner_texts()]
        print('CR1 bonus list rows:', await rows.count(), '| active challenges:', sum(1 for c in CH if c['active']), '| numeric order:', nums == sorted(nums),
              '| on-board rows:', await pg.locator('.bonus-row.board').count(), '| chip crown:', await pg.locator('.account-chip .crown').count(), '| board h2 crown:', await pg.locator('.card h2 .crown').count())
        first_open = pg.locator('.bonus-row.open').first; n_open = int((await first_open.locator('.bonus-num').inner_text()).strip('#'))
        await first_open.click(); await pg.wait_for_timeout(300)
        print('CR1 bonus sheet:', await pg.locator('.sheet .card-head .help').inner_text())
        await pg.fill('.sheet textarea', 'bonus!'); await pg.click('.sheet button:has-text("Mark complete")'); await pg.wait_for_timeout(900)
        xm = [a for f, a in calls if f == 'bingo_extra_mark'][-1]
        print('CR1 bingo_extra_mark number ok:', xm['p_number'] == n_open, '| note:', xm['p_note'], '| row now done:', await pg.locator('.bonus-row.done').count(), '| stat:', ' '.join((await pg.locator('.bingo-stats').inner_text()).split()))
        print('CR1 blackout + 1 bonus = silver: chip:', await pg.locator('.account-chip .crown').get_attribute('class'), '| gold anywhere:', await pg.locator('.crown.gold').count())
        await pg.locator('.account-chip .crown').click(force=True); await pg.wait_for_timeout(200)
        print('CR1 silver tip:', await pg.locator('.crown-tip').inner_text() if await pg.locator('.crown-tip').count() else None,
              '| tip under crown, on screen:', await pg.evaluate('(() => { const t = document.querySelector(".crown-tip").getBoundingClientRect(), c = document.querySelector(".account-chip .crown").getBoundingClientRect(); return t.top >= c.bottom && t.left >= 0 && t.right <= innerWidth; })()'),
              '| tip not grey:', await pg.locator('.crown-tip').evaluate('e => !e.closest(".crown")'))
        await pg.screenshot(path='tests/e2e/shots/crown_silver.png', clip={'x': 0, 'y': 0, 'width': 390, 'height': 260})
        await pg.wait_for_timeout(2000)
        # every other active challenge as a bonus -> gold
        for ch in CH:
            if ch['active'] and ch['number'] not in board['numbers'] and not any(c['challenge_number'] == ch['number'] for c in comps):
                comps.append({'id': 'gx%d' % ch['number'], 'board_id': 'mb1', 'player_id': TESS, 'position': None, 'challenge_number': ch['number'], 'photo_path': None, 'photo_blur': False, 'note': None, 'retracted': False, 'excluded': False, 'completed_at': iso(NOW()), 'dumpling_entry_id': None, 'lat': None, 'lng': None, 'location_text': None})
        await pg.reload(); await pg.wait_for_selector('.bonus-list .bonus-row', timeout=8000); await pg.wait_for_timeout(300)
        await pg.screenshot(path='tests/e2e/shots/crown_gold.png', clip={'x': 0, 'y': 0, 'width': 390, 'height': 260})
        print('CR1 all 64 done = gold: chip:', await pg.locator('.account-chip .crown').get_attribute('class'), '| silver anywhere:', await pg.locator('.crown.silver').count(), '| open rows left:', await pg.locator('.bonus-row.open').count())
        print('CR1 chip crown tap: tip:', await pg.locator('.crown-tip').inner_text() if await pg.locator('.crown-tip').count() else None, '| account sheet opened:', await pg.locator('.sheet').count() > 0)
        for w in (390, 320):
            await pg.set_viewport_size({'width': w, 'height': 800}); await pg.wait_for_timeout(200)
            print('CR1 %d: page overflow-x:' % w, await pg.evaluate('document.documentElement.scrollWidth > innerWidth'),
                  '| chip crown visible:', await pg.locator('.account-chip .crown').evaluate('e => { const r = e.getBoundingClientRect(), c = e.closest(".account-chip").getBoundingClientRect(); return r.width > 0 && r.right <= c.right + 0.5; }'),
                  '| bonus rows fit:', await pg.evaluate('[...document.querySelectorAll(".bonus-row")].every(r => r.scrollWidth <= r.clientWidth + 1)'))
            await pg.screenshot(path='tests/e2e/shots/blackout_%d.png' % w)
            await pg.locator('.bonus-card').screenshot(path='tests/e2e/shots/bonus_list_%d.png' % w)
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.goto(BASE + '/#board'); await pg.reload(); await pg.wait_for_timeout(1200)
        bonus_post = pg.locator('.post.square', has_text='bonus challenge #%d:' % n_open)
        print('CR1 feed bonus post:', await bonus_post.count(), '| crown on it:', await bonus_post.locator('.crown').count(), '| crowns on non-Tess posts:', await pg.locator('.post').filter(has_not_text='Tess').locator('.crown').count())
        await pg.locator('.lb-card[data-board=bingo]').click(); await pg.wait_for_timeout(300)
        print('CR1 bingo board top row:', ' '.join((await pg.locator('.lb-card.open .lb-rows li').first.inner_text()).split()), '| crowns on bingo board:', await pg.locator('.lb-card.open .crown').count(),
              '| crowns on score board:', await pg.locator('.lb-card[data-board=dumplings] .crown').count())
        await pg.locator('.lb-card.open .lb-rows li .crown').first.hover(force=True); await pg.wait_for_timeout(200)
        print('CR1 hover tip:', await pg.locator('.crown-tip').inner_text() if await pg.locator('.crown-tip').count() else None, '| board viewer opened by hover:', await pg.locator('.sheet').count() > 0)
        await pg.set_viewport_size({'width': 320, 'height': 700}); await pg.wait_for_timeout(200)
        await pg.locator('.lb-card.open .lb-rows li .crown').first.click(force=True); await pg.wait_for_timeout(200)
        print('CR1 320 row crown tap: tip:', await pg.locator('.crown-tip').count(), '| tip on screen:', await pg.locator('.crown-tip').evaluate('e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }'),
              '| board viewer opened:', await pg.locator('.sheet').count() > 0)
        await pg.screenshot(path='tests/e2e/shots/crown_tip_320.png')
        await pg.locator('.post .name-btn', has_text='Tess').first.click(); await pg.wait_for_timeout(400)
        # CR3 the glow isn't clipped: no ancestor up to the card clips the crown's glow box (::before, inset -0.4em, x1.15).
        CLIP = '''() => [...document.querySelectorAll('.crown')].map(c => {
            const r = c.getBoundingClientRect(), pad = parseFloat(getComputedStyle(c).fontSize) * 0.4 * 1.15;
            const g = {l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad};
            for (let a = c.parentElement; a && a !== document.body; a = a.parentElement) {
              const st = getComputedStyle(a); if (st.overflow === 'visible' && st.overflowX === 'visible' && st.overflowY === 'visible') continue;
              const q = a.getBoundingClientRect(); if (g.l < q.left || g.t < q.top || g.r > q.right || g.b > q.bottom) return (a.className || a.tagName) + '';
            } return null; }).filter(Boolean)'''
        await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(300)
        print('CR3 clipped glows (want []):', await pg.evaluate(CLIP), '| glow is gradient, no filter:', await pg.locator('.crown').first.evaluate('e => getComputedStyle(e, "::before").backgroundImage.startsWith("radial") && getComputedStyle(e).filter === "none"'))
        for i, sel in enumerate(['.account-chip .crown', '.lb-card.open .lb-rows li .crown']):
            await pg.locator(sel).first.evaluate('e => e.scrollIntoView({block: "center"})'); await pg.wait_for_timeout(150)
            bb = await pg.locator(sel).first.bounding_box()
            await pg.screenshot(path='tests/e2e/shots/crown_zoom_%d.png' % i, clip={'x': bb['x'] - 40, 'y': bb['y'] - 14, 'width': 120, 'height': bb['height'] + 28})
        print('CR1 player card crown:', await pg.locator('.person-card .crown').count(), '| feed title crown:', await pg.locator('.feed-title .crown').count())
        await pg.set_viewport_size({'width': 390, 'height': 844})
        # Lost blackout: one square denied -> crown gone, list locked, bonus kept.
        comps[:] = [c for c in comps if not c['id'].startswith('gx')]   # back to 1 bonus, so open rows exist
        next(c for c in comps if c['position'] == 0)['excluded'] = True
        await pg.goto(BASE + '/#bingo'); await pg.reload(); await pg.wait_for_timeout(1200)
        print('CR2 lost blackout: chip crown:', await pg.locator('.account-chip .crown').count(), '| list shown:', await pg.locator('.bonus-card').count(), '| locked text:', await pg.locator('.bonus-card .help', has_text='locked').count(),
              '| open rows disabled:', await pg.locator('.bonus-row.open').first.is_disabled(), '| done kept:', await pg.locator('.bonus-row.done').count())
        await pg.locator('.bonus-row.done').first.click(); await pg.wait_for_timeout(300)
        print('CR2 done bonus sheet: edit btn:', await pg.locator('.sheet button:has-text("✏️ Edit")').count(), '| unmark btn:', await pg.locator('.sheet button:has-text("Unmark this challenge")').count(), '| mark form:', await pg.locator('.sheet button:has-text("Mark complete")').count())
        comps[:] = saved
        PHASE['p'] = 'admin'
        await pg.goto(BASE + '/admin'); await pg.wait_for_timeout(700)
        print('L1 login: email inputs:', await pg.locator('form input[type=email]').count(), '| other-account link:', await pg.locator('text=/different account/').count(), '| password field:', await pg.locator('#ap').count())
        await pg.screenshot(path='tests/e2e/shots/admin_login.png')
        await pg.fill('#ap', 'x'); await pg.click('button[type=submit]'); await pg.wait_for_timeout(1200)
        print('   sign-in email sent:', AUTH[-1:] )
        print('11 unapproved screen:', await pg.locator('h2').first.inner_text(), '| code:', await pg.locator('.device-code').inner_text())
        DEV['approved'] = True; await pg.click('button:has-text("Check again")'); await pg.wait_for_timeout(1000)
        print('   after approval tabs:', await pg.locator('.seg-4 button').count())
        print('   devices card:', await pg.locator('.device-list li').count(), '| approve btns:', await pg.locator('.device-list button', has_text='Approve').count(), '| this device marked:', await pg.locator('text=(this device)').count())
        print('W1 summary:', await pg.locator('.schedule-summary').inner_text())
        await pg.click('button:has-text("Start & end time")'); await pg.wait_for_timeout(200)
        d1 = (NOW() + dt.timedelta(days=1)).astimezone(); d2 = d1 + dt.timedelta(hours=3)
        await pg.locator('input[type=datetime-local]').nth(0).fill(d1.strftime('%Y-%m-%dT%H:%M')); await pg.locator('input[type=datetime-local]').nth(1).fill(d2.strftime('%Y-%m-%dT%H:%M'))
        print('   window preview:', (await pg.locator('.card:has(h2:has-text("Schedule")) .help').first.inner_text())[:60])
        await pg.locator('input[type=datetime-local]').nth(1).fill((d1 - dt.timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M'))
        print('   end before start ->', await pg.locator('.card:has(h2:has-text("Schedule")) .help').first.inner_text(), '| save disabled:', await pg.locator('button:has-text("Save schedule")').is_disabled())
        await pg.locator('input[type=datetime-local]').nth(1).fill(d2.strftime('%Y-%m-%dT%H:%M'))
        await pg.click('button:has-text("Save schedule")'); await pg.wait_for_timeout(500)
        pw = [a for f, a in calls if f == 'PATCH app_settings'][-1]
        print('   window patch:', pw['frozen'], pw['open_at'] is not None and pw['close_at'] is not None, '| 3h apart:', round((dt.datetime.fromisoformat(pw['close_at'].replace('Z', '+00:00')) - dt.datetime.fromisoformat(pw['open_at'].replace('Z', '+00:00'))).total_seconds() / 3600, 2))
        await pg.click('button:has-text("Live now for")'); await pg.wait_for_timeout(200)
        await pg.click('button:has-text("Go live for this long")'); await pg.wait_for_timeout(500)
        pf = [a for f, a in calls if f == 'PATCH app_settings'][-1]
        print('   live-for patch:', pf['frozen'], pf['open_at'], '| ~2h:', round((dt.datetime.fromisoformat(pf['close_at'].replace('Z', '+00:00')) - NOW()).total_seconds() / 3600, 1))
        await pg.click('button:has-text("Freeze now")'); await pg.wait_for_timeout(500)
        print('   freeze patch:', [a for f, a in calls if f == 'PATCH app_settings'][-1])
        await pg.screenshot(path='tests/e2e/shots/admin_schedule.png', full_page=True)
        await pg.click('text=📰 Feed'); await pg.wait_for_timeout(1000)
        print('SO2 admin feed: denied comment shown crossed out:', await pg.locator('.comment.denied', has_text='rude comment').count(), '| comment deny btns:', await pg.locator('.comment button:has-text("✗ Deny")').count(),
              '| reaction buttons enabled:', await pg.locator('.react:enabled').count(), '| comment forms:', await pg.locator('.comment-form').count())
        await pg.locator('.comment.denied button:has-text("✓ Approve")').click(); await pg.wait_for_timeout(600)
        print('SO2 approve patch:', [(f, a) for f, a in calls if f == 'PATCH post_comments'][-1:])
        print('8 admin deny btns:', await pg.locator('button:has-text("✗ Deny")').count(), '| approve btns:', await pg.locator('button:has-text("✓ Approve")').count(), '| leaderboards in admin feed:', await pg.locator('.lb-grid').count())
        await pg.locator('text=✗ Deny').first.click(); await pg.wait_for_timeout(500)
        print('  patch:', [c for c in calls if c[0].startswith('PATCH')][-1])
        await pg.click('text=🏠 Home'); await pg.wait_for_timeout(500); await pg.click('text=manage'); await pg.wait_for_timeout(500)
        print('  players listed:', await pg.locator('.player-list li').count())
        n0 = len(calls); await pg.click('.seg-4 >> text=🎯 Bingo'); await pg.wait_for_timeout(3000)
        print('  pageerrors so far:', errs[-2:]); print('  admin bingo requests in 3s:', len(calls) - n0, '| edit btn:', await pg.locator('.card-head button.link').all_inner_texts())
        print('  admin bingo tab: board review gone:', await pg.locator('text=/whole board/i').count() == 0, '| cards:', await pg.locator('.card h2').all_inner_texts())
        await pg.screenshot(path='tests/e2e/shots/v5_admin_bingo.png')
        print('A4 no needs-dumpling checkbox:', await pg.locator('text=needs dumpling').count() == 0)
        await pg.click('button:has-text("Paste the whole list")'); await pg.wait_for_timeout(200)
        await pg.fill('#paste-ch', '\n'.join(f'{i}. Pasted challenge {i}' for i in range(1, 21)) + '\n\n')
        print('A4 paste: count text:', (await pg.locator('.paste-box .help strong').first.inner_text()), '| preview items:', await pg.locator('.paste-preview li').count())
        await pg.set_viewport_size({'width': 320, 'height': 844}); await pg.wait_for_timeout(150)
        await pg.locator('.paste-box').scroll_into_view_if_needed(); await pg.screenshot(path='tests/e2e/shots/admin_paste_320.png')
        print('A4 paste 320 overflow-x:', await pg.evaluate('document.documentElement.scrollWidth > innerWidth'))
        await pg.set_viewport_size({'width': 390, 'height': 844})
        await pg.click('button:has-text("Replace the list with these 20")'); await pg.click('button:has-text("Tap again: replace")'); await pg.wait_for_timeout(800)
        rc = [a for f, a in calls if f == 'admin_replace_challenges'][-1]
        print('  admin_replace_challenges: lines', len(rc['p_lines']), '| first:', rc['p_lines'][0], '| result:', await pg.locator('.ok-banner').last.inner_text())
        await pg.locator('.card-head button.link', has_text='edit').click(); await pg.wait_for_timeout(500)
        print('  needs-dumpling toggles:', await pg.locator('text=🥟 needs dumpling').count())
        print('HEADER x-admin-device sent  player pages:', hdr['player'], ' admin pages:', hdr['admin'])
        print('BAD SIGNATURES:', bad); print('pageerrors:', errs); await b.close()
asyncio.run(main())


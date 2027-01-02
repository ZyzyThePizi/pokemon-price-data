"""Which card's art is visible in a box's photo (match-sealed-art.mjs). SIFT features of each candidate's art,
placed in the photo by a similarity transform; the count of features that agree is the score.

    python scripts/sealed_art.py jobs.json out.json <picture cache folder>

jobs: [{"key", "box": url, "cands": [{"id", "url"}]}]  →  {key: {"best", "score", "other", "same"}}
`other` is the best score of a candidate with different art; `same` lists the reprints with the best one's art.
"""
import hashlib
import json
import os
import pathlib
import sys
import time
import urllib.request

from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from concurrent.futures.process import BrokenProcessPool

import cv2
import numpy as np

AGENT = 'CIAC-Catalog/1.0 (https://ciac-tcg.com)'
cv2.setNumThreads(4)


def fetch(url, folder):
    f = folder / (hashlib.sha1(url.encode()).hexdigest() + '.img')
    if f.exists():
        return f.read_bytes()
    try:
        data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT}), timeout=30).read()
    except Exception as err:  # a dead picture is no candidate
        print(f'  {url}: {err}', file=sys.stderr)
        return b''
    part = f.with_suffix(f'.{os.getpid()}.part')
    part.write_bytes(data)
    part.replace(f)
    time.sleep(0.15)
    return data


def features(sift, data, art=False):
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE) if data else None
    if img is None:
        return None
    if art:  # the picture window: the frame and the card's words look alike on every card
        h, w = img.shape
        img = img[int(h * .11):int(h * .52), int(w * .08):int(w * .92)]
        img = cv2.resize(img, (400, int(400 * img.shape[0] / img.shape[1])), interpolation=cv2.INTER_CUBIC)
    points, descriptors = sift.detectAndCompute(img, None)
    return (points, descriptors) if descriptors is not None and len(points) > 8 else None


def agreeing(matcher, a, b):
    if a is None or b is None:
        return 0
    pairs = matcher.knnMatch(a[1], b[1], k=2)
    good = [p[0] for p in pairs if len(p) == 2 and p[0].distance < 0.75 * p[1].distance]
    if len(good) < 8:
        return 0
    src = np.float32([a[0][m.queryIdx].pt for m in good])
    dst = np.float32([b[0][m.trainIdx].pt for m in good])
    move, inside = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=4)
    if inside is None or not 0.1 < float(np.hypot(move[0, 0], move[0, 1])) < 4:
        return 0
    return len({tuple(np.round(dst[i]).astype(int)) for i in range(len(good)) if inside[i]})


LEAST = 14  # features of one booster's art, laid out alike, before it counts


def pack_features(sift, data):
    """A booster's own art: the logo strip on top and the card-count strip below are on every pack."""
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE) if data else None
    if img is None:
        return None
    img = img[int(img.shape[0] * .15):int(img.shape[0] * .88)]
    img = cv2.resize(img, None, fx=440 / img.shape[0], fy=440 / img.shape[0], interpolation=cv2.INTER_AREA)
    points, descriptors = sift.detectAndCompute(img, None)
    return (np.float32([p.pt for p in points]), descriptors, img.shape) if descriptors is not None and len(points) > 8 else None


def place(ref, good, points, free, width, others):
    """Where one booster lies among the box's free features → (score, its outline). `good`: the ref's matches
    (ref index, box index, distance); `others`: per box feature, how close another set's booster comes to it: a match
    no closer than that is something every pack has (lettering, foil) and doesn't count."""
    good = [m for m in good if free[m[1]]]
    if len(good) < 8:
        return 0, None
    src = np.float32([ref[0][m[0]] for m in good])
    dst = points[[m[1] for m in good]]
    move, inside = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=4)
    if inside is None:
        return 0, None
    high, wide = ref[2]
    scale = float(np.hypot(move[0, 0], move[0, 1]))
    turn = abs(float(np.degrees(np.arctan2(move[1, 0], move[0, 0]))))
    # a pack in a box is upright or gently tilted, and takes a fair part of the picture
    if not 0.12 * width < scale * min(wide, high * .8) < 0.8 * width or turn > 40:
        return 0, None
    score = len({tuple(np.round(dst[i]).astype(int)) for i, m in enumerate(good) if inside[i] and m[2] <= others[m[1]]})
    corners = np.float32([[0, 0], [wide, 0], [wide, high], [0, high]]) @ move[:, :2].T + move[:, 2]
    return score, corners.astype(np.float32)


def overlap(a, b):
    area, _ = cv2.intersectConvexConvex(a, b)
    return area / max(1.0, min(cv2.contourArea(a), cv2.contourArea(b)))


WORKER = {}


def ready(refs, folder):
    """The boosters' features and one index over all of them, once a process."""
    cv2.setNumThreads(1)
    sift = cv2.SIFT_create(nfeatures=2500, contrastThreshold=0.02)
    feats = [(r, pack_features(sift, fetch(r['url'], folder))) for r in refs]
    feats = [(r, f) for r, f in feats if f is not None]
    sets = sorted({r['set'] for r, _ in feats})
    index = cv2.FlannBasedMatcher(dict(algorithm=1, trees=6), dict(checks=64))
    index.add([np.concatenate([f[1] for _, f in feats])])
    index.train()
    cv2.setRNGSeed(1)
    WORKER.update(feats=feats, sets=sets, index=index, folder=folder,
                  owner=np.concatenate([np.full(len(f[1]), sets.index(r['set'])) for r, f in feats]))


def look(job):
    """One box's photo → (key, [{"set", "score", "other"}]), one entry per booster seen; None when unreadable."""
    feats, sets, index, owner = (WORKER[k] for k in ('feats', 'sets', 'index', 'owner'))
    data = fetch(job['box'], WORKER['folder'])
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE) if data else None
    if img is None:
        return job['key'], None
    keys, descriptors = cv2.SIFT_create(nfeatures=9000, contrastThreshold=0.015).detectAndCompute(img, None)
    found = []
    if descriptors is None or len(keys) <= 12:
        return job['key'], found
    points = np.float32([p.pt for p in keys])
    nearest = index.knnMatch(descriptors, k=8)
    votes = np.zeros(len(sets))
    for near in nearest:
        first = owner[near[0].trainIdx]
        rest = next((m.distance for m in near[1:] if owner[m.trainIdx] != first), None)
        if rest is None or near[0].distance < 0.85 * rest:
            votes[first] += 1
    likely = {sets[i] for i in np.argsort(votes)[::-1][:20] if votes[i] >= 4}
    others = {s: np.array([next((m.distance for m in near if sets[owner[m.trainIdx]] != s), near[-1].distance)
                           for near in nearest]) for s in likely}
    tree = cv2.FlannBasedMatcher(dict(algorithm=1, trees=6), dict(checks=96))  # the photo's, asked by every booster
    tree.add([descriptors])
    tree.train()
    cands = []
    for r, f in feats:
        if r['set'] not in likely:
            continue
        pairs = tree.knnMatch(f[1], k=2)
        good = [(p[0].queryIdx, p[0].trainIdx, p[0].distance) for p in pairs if len(p) == 2 and p[0].distance < 0.78 * p[1].distance]
        if len(good) >= 8:
            cands.append((r, f, good))
    free = np.ones(len(points), bool)
    while len(found) < 4 and cands:
        tried = [(*place(f, good, points, free, img.shape[1], others[r['set']]), r) for r, f, good in cands]
        tried = sorted((t for t in tried if t[1] is not None), key=lambda t: -t[0])
        if not tried or tried[0][0] < LEAST:
            break
        score, corners, ref = tried[0]
        rival = max((t[0] for t in tried[1:] if t[2]['set'] != ref['set'] and overlap(t[1], corners) > .4), default=0)
        if score >= 2 * rival:
            found.append({'set': ref['set'], 'score': score, 'other': rival})
        for i in np.flatnonzero(free):  # this pack is accounted for, sure or not
            if cv2.pointPolygonTest(corners, (float(points[i][0]), float(points[i][1])), False) >= 0:
                free[i] = False
    return job['key'], found


def packs(jobs, refs, folder, save):
    """jobs: [{"key", "box"}]; refs: [{"set", "url"}] → {key: the boosters seen}. `save` gets the answers so far, so a
    run that dies keeps them; a worker lost to memory is followed by a smaller pool."""
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda u: fetch(u, folder), {r['url'] for r in refs} | {j['box'] for j in jobs}))
    out, left = {}, list(jobs)
    workers = max(1, min(4, (os.cpu_count() or 2) - 1))
    while left:
        try:
            with ProcessPoolExecutor(workers, initializer=ready, initargs=(refs, folder)) as pool:
                for key, found in pool.map(look, left):
                    left = [j for j in left if j['key'] != key]
                    if found is not None:
                        out[key] = found
                    if len(left) % 20 == 0:
                        save(out)
                        print(f'  {len(jobs) - len(left)}/{len(jobs)}', flush=True)
        except BrokenProcessPool:
            if workers == 1:
                print(f'  gave up on {left[0]["box"]}', file=sys.stderr)
                left = left[1:]
            print(f'  a worker died with {len(left)} boxes left', file=sys.stderr)
            workers = max(1, workers - 1)
    return out


def main(jobs_file, out_file, folder):
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    sift = cv2.SIFT_create(nfeatures=6000, contrastThreshold=0.02)
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    jobs = json.loads(pathlib.Path(jobs_file).read_text(encoding='utf-8'))
    if isinstance(jobs, dict):  # {"refs", "jobs"}: which boosters each box shows
        def save(found):
            pathlib.Path(out_file).write_text(json.dumps(found), encoding='utf-8')
        save(packs(jobs['jobs'], jobs['refs'], folder, save))
        return
    cards, out = {}, {}
    wanted = {j['box'] for j in jobs} | {c['url'] for j in jobs for c in j['cands']}
    with ThreadPoolExecutor(4) as pool:  # a few at a time, each followed by a pause
        list(pool.map(lambda u: fetch(u, folder), wanted))
    print(f'  {len(wanted)} pictures ready', flush=True)
    for n, job in enumerate(jobs, 1):
        box = features(sift, fetch(job['box'], folder))
        if box is None:
            continue
        for c in job['cands']:
            if c['url'] not in cards:
                cards[c['url']] = features(sift, fetch(c['url'], folder), art=True)
        scores = sorted(((agreeing(matcher, cards[c['url']], box), c['id'], c['url']) for c in job['cands']), reverse=True)
        if not scores:
            continue
        score, best, url = scores[0]
        other, same = 0, []
        for s, c, u in scores[1:]:
            if s < 8:
                other = max(other, s)
                break
            if agreeing(matcher, cards[u], cards[url]) >= 25:  # the same picture
                same.append(c)
            else:
                other = max(other, s)
        out[job['key']] = {'best': best, 'score': score, 'other': other, 'same': same}
        if n % 25 == 0:
            print(f'  {n}/{len(jobs)}', flush=True)
    pathlib.Path(out_file).write_text(json.dumps(out), encoding='utf-8')


if __name__ == '__main__':
    main(*sys.argv[1:4])

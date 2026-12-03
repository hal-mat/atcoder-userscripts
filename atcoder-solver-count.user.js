// ==UserScript==
// @name         AtCoder 正解者数表示
// @name:en      AtCoder Solver Count
// @namespace    https://github.com/hal-mat/atcoder-userscripts
// @version      1.3.0
// @description  問題一覧と各問題のページに正解者数 / 提出者数を表示し、ABC の B 問題以降では後ろの問題の方が解かれていれば知らせます。
// @description:en Shows accepted / submitted user counts on AtCoder task lists and task pages, and on ABC task pages (B and later) alerts when a later problem has more solvers.
// @author       hal-mat
// @license      Apache-2.0
// @homepageURL  https://github.com/hal-mat/atcoder-userscripts
// @supportURL   https://github.com/hal-mat/atcoder-userscripts/issues
// @downloadURL  https://raw.githubusercontent.com/hal-mat/atcoder-userscripts/main/atcoder-solver-count.user.js
// @updateURL    https://raw.githubusercontent.com/hal-mat/atcoder-userscripts/main/atcoder-solver-count.user.js
// @match        https://atcoder.jp/contests/*/tasks
// @match        https://atcoder.jp/contests/*/tasks?*
// @match        https://atcoder.jp/contests/*/tasks/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
    'use strict';

    // 開催中は公式順位表の自動更新と同じ 80〜100 秒間隔で正解者数を取り直します。false にすると読み込み時だけ取得します。
    const AUTO_REFRESH = true;
    // 問題ページ: その問題の正解者数 / 提出者数を、実行時間制限の行に表示します。false で無効。
    const TASK_COUNT = true;
    // 問題ページ: 後ろの問題の方が正解者が多ければ alert で知らせます（旧 HalMatAtcoderExtension）。false で無効。
    const NEXT_HINT = true;
    const NEXT_HINT_CONTESTS = /^abc/;
    // A は B とほぼ同数になりやすく、毎回「about as difficult」が出てしまうので除く。
    const NEXT_HINT_SKIP = ['A'];
    // 開催中に知らせ直す間隔。元の拡張と同じ 2^19 ms（約 8.7 分）。
    const NEXT_HINT_INTERVAL = 1 << 19;

    const REFRESH_INTERVAL = [80_000, 100_000];
    // 終了間際の提出は判定待ちが残るため、終了後しばらくは開催中として扱う。
    const LIVE_GRACE = 10 * 60_000;
    // 順位表 JSON は ABC で 10MB 前後あり、続けて取ると 429 が返る。
    // 集計結果だけを保存して、問題一覧・問題ページ・別のタブで使い回す。
    const TTL_LIVE = 60_000;
    const TTL_RECENT = 10 * 60_000;
    const TTL_FINAL = 24 * 60 * 60_000;
    const COOL_DOWN = 3_000;
    const CACHE_KEY = 'ac-solver-count:v2';
    const OLD_CACHE_KEY = 'ac-solver-count:v1';
    const CACHE_LIMIT = 50;
    const STYLE_ID = 'ac-solver-count-style';
    const COLUMN_INDEX = 2; // 問題名の右
    const FATAL = new Set(['login', 'none']);

    const TEXT = {
        ja: {
            head: '正解者数',
            tries: '提出者数',
            headTitle: '順位表から集計した正解者数 / 提出者数です。コンテスト時間外の提出は含みません。',
            refresh: '順位表から取り直す',
            loading: '読込中…',
            asOf: time => `${time} 時点`,
            fetchedAt: time => `取得: ${time}`,
            participants: n => `参加者 ${n} 人（1回以上提出）`,
            frozen: '凍結中',
            frozenNote: '順位表の凍結中は、凍結後の結果が反映されません。',
            cell: (ac, tries) => `正解 ${ac} 人 / 提出 ${tries} 人`,
            rates: (ofTries, ofAll) => `提出者の ${ofTries}・参加者の ${ofAll} が正解`,
            pending: n => `判定待ち ${n} 人`,
            missing: '順位表にこの問題がありません。',
            errors: { login: '要ログイン', none: '順位表なし', busy: '混雑中', failed: '取得失敗' },
            errorTitle: {
                login: '順位表を見るにはログインが必要です。',
                none: 'このコンテストには順位表がありません。',
                busy: 'アクセスが集中しています (429)。少し待ってから取り直してください。',
                failed: '順位表を取得できませんでした。',
            },
        },
        en: {
            head: 'Solved',
            tries: 'Submitted',
            headTitle: 'Accepted / submitted users, counted from the standings. Submissions outside the contest are not included.',
            refresh: 'Reload from the standings',
            loading: 'Loading…',
            asOf: time => `as of ${time}`,
            fetchedAt: time => `Fetched: ${time}`,
            participants: n => `${n} participants (submitted at least once)`,
            frozen: 'Frozen',
            frozenNote: 'The standings are frozen; results after the freeze are not shown.',
            cell: (ac, tries) => `Accepted ${ac} / Submitted ${tries}`,
            rates: (ofTries, ofAll) => `${ofTries} of submitters, ${ofAll} of participants`,
            pending: n => `Pending: ${n}`,
            missing: 'This task is not in the standings.',
            errors: { login: 'Sign in', none: 'No standings', busy: 'Busy', failed: 'Failed' },
            errorTitle: {
                login: 'Sign in to see the standings.',
                none: 'This contest has no standings.',
                busy: 'Too many requests (429). Wait a moment and reload.',
                failed: 'Could not load the standings.',
            },
        },
    };

    const page = location.pathname.match(/^\/contests\/([^/]+)\/tasks(?:\/([^/]+))?\/?$/);
    if (!page) return;
    const contestId = page[1];
    const taskId = page[2] && decodeURIComponent(page[2]);

    // ===== 共通: 順位表の取得・集計・保存 =====

    // ページの endTime (moment) を優先し、読めない実行環境では timeanddate へのリンク（日本時間）から読む。
    function contestEnd() {
        const end = window.endTime ? Number(window.endTime) : NaN;
        if (Number.isFinite(end)) return end;
        const links = document.querySelectorAll('.contest-duration a[href*="timeanddate.com"]');
        const iso = links.length ? new URL(links[links.length - 1].href).searchParams.get('iso') : null;
        const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(iso ?? '');
        return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : NaN;
    }
    const contestEndsAt = contestEnd();
    const isLive = () => Number.isFinite(contestEndsAt) && Date.now() < contestEndsAt + LIVE_GRACE;

    function ttlOf(stats) {
        if (isLive()) return TTL_LIVE;
        // 古い unrated コンテストは Fixed が false のまま残るので、終了からの経過時間でも判断する。
        if (stats.fixed || Date.now() - contestEndsAt > TTL_FINAL) return TTL_FINAL;
        return TTL_RECENT;
    }
    // minTtl: 開催中でもこの時間までは保存済みの集計を使う（問題ページの通知用）。
    const isFresh = (stats, minTtl = 0) => !!stats && Date.now() - stats.at < Math.max(ttlOf(stats), minTtl);

    function readCache() {
        try {
            const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
            return cache && typeof cache === 'object' ? cache : {};
        } catch {
            return {};
        }
    }

    function loadStats() {
        const stats = readCache()[contestId];
        return stats && typeof stats.at === 'number' && stats.tasks && typeof stats.tasks === 'object' ? stats : null;
    }

    function saveStats(stats) {
        try {
            const cache = readCache();
            cache[contestId] = stats;
            const old = Object.keys(cache).sort((a, b) => (cache[b].at || 0) - (cache[a].at || 0)).slice(CACHE_LIMIT);
            for (const id of old) delete cache[id];
            localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
            localStorage.removeItem(OLD_CACHE_KEY); // v1.0 の形式で保存した分
        } catch {
            // 保存できない環境でも表示は続ける。
        }
    }

    class LoadError extends Error {
        constructor(kind) {
            super(kind);
            this.kind = kind;
        }
    }

    async function fetchStats() {
        let res;
        try {
            res = await fetch(`/contests/${contestId}/standings/json`, { cache: 'no-store' });
        } catch {
            throw new LoadError('failed');
        }
        // 未ログインだと順位表 JSON の代わりにログインページへ転送される。
        if (res.redirected && new URL(res.url).pathname === '/login') throw new LoadError('login');
        if (res.status === 404) throw new LoadError('none');
        if (res.status === 429) throw new LoadError('busy');
        if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) throw new LoadError('failed');
        return summarize(await res.json());
    }

    // 公式順位表の「正解者数 / 提出者数」と同じ数え方: 結果があれば提出者、Status が 1 なら正解者。
    function summarize(data) {
        // キーは TaskInfo の順（A, B, C, …）。後ろの問題を探すときにこの順を使う。
        const tasks = {};
        for (const task of data.TaskInfo || []) {
            tasks[task.TaskScreenName] = { label: task.Assignment, ac: 0, tries: 0, pending: 0 };
        }
        const ids = Object.keys(tasks);
        let participants = 0;
        let frozen = false;
        for (const user of data.StandingsData || []) {
            if (!user.UserScreenName) continue;
            const results = user.TaskResults || {};
            let submitted = false;
            for (const id of ids) {
                const result = results[id];
                if (!result) continue;
                submitted = true;
                const counts = tasks[id];
                counts.tries += 1;
                if (result.Status === 1) counts.ac += 1;
                if (result.Pending) counts.pending += 1;
                if (result.Frozen) frozen = true;
            }
            if (submitted) participants += 1;
        }
        return { at: Date.now(), fixed: data.Fixed === true, frozen, participants, tasks };
    }

    // 問題ページの表示と通知が同時に取りに行っても、10MB の取得は 1 回にまとめる。
    let refreshing = null;
    function refreshStats() {
        refreshing ??= fetchStats()
            .then(stats => {
                saveStats(stats);
                return stats;
            })
            .finally(() => {
                refreshing = null;
            });
        return refreshing;
    }

    // ===== 共通: 表示の取得・自動更新と部品 =====

    // 問題一覧と問題ページで共通の、取得・自動更新・↻ の状態。render は状態が変わるたびに呼ばれる。
    function createUpdater(render) {
        const state = { current: loadStats(), error: null, busy: false, coolUntil: 0 };
        let inFlight = null;
        let timer = 0;

        const canAutoRefresh = () => AUTO_REFRESH && isLive() && !(state.error && FATAL.has(state.error.kind));
        const canRefresh = () => !state.busy && Date.now() >= state.coolUntil;

        function schedule() {
            clearTimeout(timer);
            if (!canAutoRefresh()) return;
            const [min, max] = REFRESH_INTERVAL;
            // 隠れているタブでは取りに行かず、表示に戻ったときに取り直す。
            timer = setTimeout(() => {
                if (!document.hidden) update();
            }, min + Math.random() * (max - min));
        }

        function update(force = false) {
            inFlight ??= (async () => {
                const cached = loadStats();
                if (!force && isFresh(cached)) {
                    state.current = cached;
                    state.error = null;
                    return;
                }
                // 取り直している間も、古い集計があれば表示しておく。
                state.current = cached ?? state.current;
                state.busy = true;
                render();
                try {
                    state.current = await refreshStats();
                    state.error = null;
                } catch (e) {
                    state.error = e instanceof LoadError ? e : new LoadError('failed');
                    if (!(e instanceof LoadError)) console.warn('[AtCoder 正解者数]', e);
                } finally {
                    state.busy = false;
                    state.coolUntil = Date.now() + COOL_DOWN;
                    setTimeout(render, COOL_DOWN); // ↻ を押せる状態に戻す
                }
            })().finally(() => {
                inFlight = null;
                render();
                schedule();
            });
            return inFlight;
        }

        document.addEventListener('visibilitychange', () => {
            if (document.hidden || !canAutoRefresh()) return;
            if (!state.current || Date.now() - state.current.at >= REFRESH_INTERVAL[0]) update();
        });

        return {
            state,
            update,
            canRefresh,
            refresh() {
                if (canRefresh()) update(true);
            },
        };
    }

    // 表示の言語と、問題一覧・問題ページで共通の部品。sample は言語の判定に使うページ上の文字列。
    function createView(sample) {
        const lang = ['ja', 'en'].includes(window.LANG) ? window.LANG : /[぀-ヿ一-鿿]/.test(sample) ? 'ja' : 'en';
        const T = TEXT[lang];
        const locale = lang === 'ja' ? 'ja-JP' : 'en-US';
        const percent = (n, d) => (d ? `${(100 * n / d).toFixed(1)}%` : '-');

        function formatTime(at, withDate = false) {
            const date = new Date(at);
            return withDate
                ? date.toLocaleString(locale, { hour12: false })
                : date.toLocaleTimeString(locale, { hour12: false });
        }

        function makeButton() {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'ac-solver-refresh';
            button.textContent = '↻';
            button.title = T.refresh;
            button.setAttribute('aria-label', T.refresh);
            return button;
        }

        function renderStatus(el, { busy, error, current }) {
            el.classList.remove('is-error');
            el.replaceChildren();
            if (busy) {
                el.textContent = T.loading;
            } else if (error) {
                el.classList.add('is-error');
                if (error.kind === 'login') {
                    const link = document.createElement('a');
                    link.href = `/login?continue=${encodeURIComponent(location.href)}`;
                    link.textContent = T.errors.login;
                    el.append(link);
                } else {
                    el.textContent = T.errors[error.kind];
                }
            } else if (current && (isLive() || current.frozen)) {
                el.textContent = `${current.frozen ? `${T.frozen} ` : ''}${T.asOf(formatTime(current.at))}`;
            }
        }

        function summaryTitle({ error, current }) {
            const lines = [T.headTitle];
            if (current) {
                lines.push(T.participants(current.participants), T.fetchedAt(formatTime(current.at, true)));
                if (current.frozen) lines.push(T.frozenNote);
            }
            if (error) lines.push(T.errorTitle[error.kind]);
            return lines.join('\n');
        }

        function countsTitle({ ac, tries, pending }, participants) {
            return [
                T.cell(ac, tries),
                T.rates(percent(ac, tries), percent(ac, participants)),
                pending ? T.pending(pending) : '',
            ].filter(Boolean).join('\n');
        }

        function acText(ac) {
            const span = document.createElement('span');
            span.className = 'ac-solver-ac';
            span.textContent = String(ac);
            return span;
        }

        return { T, makeButton, renderStatus, summaryTitle, countsTitle, acText };
    }

    function installStyle() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .ac-solver-cell {
                font-variant-numeric: tabular-nums;
                /* 帯の長さ = 参加者（1回以上提出）のうち正解した割合 */
                background-image: linear-gradient(90deg, rgba(0, 170, 62, .16) var(--ac-solver-rate, 0%), transparent 0);
                background-repeat: no-repeat;
            }
            .ac-solver-ac {
                color: #00aa3e;
                font-weight: bold;
            }
            .ac-solver-tries {
                color: #888;
                font-size: 90%;
            }
            .ac-solver-refresh {
                margin-left: .25em;
                padding: 0 .2em;
                border: 0;
                background: none;
                color: #337ab7;
                font-weight: normal;
                line-height: 1;
            }
            .ac-solver-refresh:disabled {
                color: #ccc;
            }
            .ac-solver-status {
                display: block;
                color: #888;
                font-size: 11px;
                font-weight: normal;
            }
            .ac-solver-status.is-inline {
                display: inline;
                margin-left: .3em;
            }
            .ac-solver-status.is-error,
            .ac-solver-status.is-error a {
                color: #c9302c;
            }
        `;
        document.head.append(style);
    }

    // ===== 問題一覧: 正解者数の列 =====

    function setupList() {
        function taskIdOf(row) {
            for (const link of row.querySelectorAll('a[href]')) {
                const m = link.pathname.match(/^\/contests\/[^/]+\/tasks\/([^/]+)$/);
                if (m) return decodeURIComponent(m[1]);
            }
            return null;
        }

        const table = [...document.querySelectorAll('table')]
            .find(t => t.tHead?.rows.length && [...t.tBodies].some(body => [...body.rows].some(taskIdOf)));
        if (!table || table.querySelector('.ac-solver-head')) return;

        const headRow = table.tHead.rows[table.tHead.rows.length - 1];
        const view = createView(headRow.textContent);
        const { T } = view;

        const head = document.createElement('th');
        head.className = 'text-center no-break ac-solver-head';
        head.setAttribute('width', '10%');
        const button = view.makeButton();
        const status = document.createElement('span');
        status.className = 'ac-solver-status';
        head.append(T.head, button, status);

        const cells = [];
        for (const body of table.tBodies) {
            for (const row of body.rows) {
                const id = taskIdOf(row);
                const td = document.createElement('td');
                td.className = 'text-center no-break ac-solver-cell';
                row.insertBefore(td, row.cells[COLUMN_INDEX] ?? null);
                cells.push({ td, id });
            }
        }
        headRow.insertBefore(head, headRow.cells[COLUMN_INDEX] ?? null);

        const updater = createUpdater(render);
        const { state } = updater;
        button.addEventListener('click', updater.refresh);

        function renderCell(td, id) {
            const counts = id && state.current ? state.current.tasks[id] : null;
            td.replaceChildren();
            td.style.removeProperty('--ac-solver-rate');
            if (!counts) {
                td.textContent = !id ? '' : !state.current && state.busy ? '…' : '-';
                td.title = !id ? '' : state.current ? T.missing : state.error ? T.errorTitle[state.error.kind] : '';
                return;
            }
            const triesText = document.createElement('span');
            triesText.className = 'ac-solver-tries';
            triesText.textContent = ` / ${counts.tries}`;
            td.append(view.acText(counts.ac), triesText);
            const all = state.current.participants;
            if (all) td.style.setProperty('--ac-solver-rate', `${(100 * counts.ac / all).toFixed(2)}%`);
            td.title = view.countsTitle(counts, all);
        }

        function render() {
            if (state.error?.kind === 'none' && !state.current) {
                // 常設コンテストなど順位表の無いページには、空の列を残さない。
                head.remove();
                for (const { td } of cells) td.remove();
                return;
            }
            button.disabled = !updater.canRefresh();
            view.renderStatus(status, state);
            head.title = view.summaryTitle(state);
            for (const { td, id } of cells) renderCell(td, id);
        }

        installStyle();
        render();
        updater.update();
    }

    // ===== 問題ページ: その問題の正解者数 =====

    function setupTaskCount() {
        // 「実行時間制限: 2 sec / メモリ制限: 1024 MiB」の行に続けて出す。
        const limits = [...document.querySelectorAll('#main-container p')].find(p => /実行時間制限|Time Limit/.test(p.textContent));
        if (!limits || limits.querySelector('.ac-solver-task')) return;
        const view = createView(limits.textContent);
        const { T } = view;

        const box = document.createElement('span');
        box.className = 'ac-solver-task';
        const counts = document.createElement('span');
        const button = view.makeButton();
        const status = document.createElement('span');
        status.className = 'ac-solver-status is-inline';
        box.append(counts, button, status);
        limits.append(box);

        const updater = createUpdater(render);
        const { state } = updater;
        button.addEventListener('click', updater.refresh);

        function render() {
            if (state.error?.kind === 'none' && !state.current) {
                box.remove();
                return;
            }
            button.disabled = !updater.canRefresh();
            view.renderStatus(status, state);
            box.title = view.summaryTitle(state);
            const task = state.current?.tasks[taskId];
            counts.replaceChildren(` / ${T.head}: `);
            if (task) {
                counts.append(view.acText(task.ac), ` / ${T.tries}: ${task.tries}`);
                counts.title = view.countsTitle(task, state.current.participants);
            } else {
                counts.append(!state.current && state.busy ? '…' : '-');
                // 読込中やエラーのときは、まとめの説明（box の title）をそのまま見せる。
                if (state.current) counts.title = T.missing;
                else counts.removeAttribute('title');
            }
        }

        installStyle();
        render();
        updater.update();
    }

    // ===== 問題ページ: 後ろの問題の方が解かれていれば知らせる =====

    function setupNextHint() {
        // タイトルは「A - 問題名」。除く問題では 10MB の順位表を取りに行かない。
        const label = document.title.match(/^(\S+) - /)?.[1];
        if (!NEXT_HINT_CONTESTS.test(contestId) || NEXT_HINT_SKIP.includes(label)) return;

        let checkedAt = 0;
        let timer = 0;
        let done = false;

        async function check() {
            checkedAt = Date.now();
            clearTimeout(timer);
            // 終わったコンテストは数が変わらないので、知らせ直さない。
            if (isLive()) {
                timer = setTimeout(() => {
                    if (!document.hidden) check();
                }, NEXT_HINT_INTERVAL);
            }
            // 問題を行き来するたびに 10MB を取り直さないよう、開催中も約 8.7 分前までの集計は使い回す。
            // 表示の側がちょうど取り直しているときは、その結果を待って同じ数で知らせる。
            let stats = loadStats();
            try {
                if (refreshing) stats = await refreshing;
                else if (!isFresh(stats, NEXT_HINT_INTERVAL)) stats = await refreshStats();
            } catch (e) {
                // ログイン切れや 429 では alert を出さない。
                console.info('[AtCoder 正解者数]', e instanceof LoadError ? e.kind : e);
                return;
            }
            // 問題数（4・6・7・8 問）や Ex などの記号は、順位表の TaskInfo の順と Assignment に従う。
            const ids = Object.keys(stats.tasks);
            const index = ids.indexOf(taskId);
            const later = index < 0 ? [] : ids.slice(index + 1).map(id => stats.tasks[id]);
            const now = stats.tasks[taskId];
            // 最後の問題・順位表に無い問題は比べる相手がいない。タイトルが読めなかったときは、ここで除く問題も外す。
            if (!later.length || NEXT_HINT_SKIP.includes(now.label)) {
                done = true;
                clearTimeout(timer);
                return;
            }
            // 判定は元の拡張と同じ: 正解者が多ければ easier、そうでなくても 9/8 倍未満なら about as difficult。
            const flagged = later.filter(task => now.ac < ((task.ac * 9) >> 3));
            if (!flagged.length) return;
            const easier = flagged.filter(task => now.ac < task.ac);
            const similar = flagged.filter(task => now.ac >= task.ac);
            const problems = tasks => `Problem${tasks.length > 1 ? 's' : ''} ${tasks.map(task => task.label).join(', ')}`;
            const lines = [];
            if (easier.length) lines.push(`${problems(easier)} may be easier than this one!`);
            if (similar.length) lines.push(`${problems(similar)} may be about as difficult as this one.`);
            lines.push('', `This Problem (${now.label}) AC: ${now.ac}`);
            for (const task of flagged) lines.push(`${task.label} AC: ${task.ac}`);
            alert(lines.join('\n'));
        }

        // 裏で開いたタブでいきなり alert が出ないよう、表示されてから確かめる。
        document.addEventListener('visibilitychange', () => {
            if (document.hidden || done) return;
            if (!checkedAt || (isLive() && Date.now() - checkedAt >= NEXT_HINT_INTERVAL)) check();
        });
        if (!document.hidden) check();
    }

    if (taskId) {
        if (TASK_COUNT) setupTaskCount();
        if (NEXT_HINT) setupNextHint();
    } else {
        setupList();
    }
})();

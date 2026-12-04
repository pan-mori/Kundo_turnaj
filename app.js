// ============================================================================
// Turnaj KUNDO - správce turnajů
//
// Každý turnaj je JEDNA disciplína (meč NEBO puklíř) a zabírá celou obrazovku.
// Data jsou perzistentní a sdílená: ukládají se přes /api do databáze (Vercel
// Blob v produkci), takže zůstanou po F5 i po restartu serveru a vidí je každý.
// ============================================================================

const COLORS = ['red', 'blue', 'green', 'yellow'];

const DISCIPLINES = {
    mec: { label: 'Meč', icon: '🗡️' },
    puklir: { label: 'Puklíř', icon: '🛡️' },
};

// Výchozí seznamy hráčů (předvyplní se při zakládání nového turnaje).
const DEFAULT_ROSTERS = {
    mec: [
        'Honza Sax', 'Roman Král', 'Radek Vyskočil', 'Josef Rydlo',
        'Pan Mori', 'Václav Hutník', 'Novotný Radek', 'Petr Erlebach',
        'Ondra Novák', 'Petr Ospálek', 'David Smyk Vorel', 'Vít Hrachový',
        'Dan Bělina', 'Daniel Kocur', 'Ondřej Paprskář', 'Matěj Palka',
    ],
    puklir: [
        'Dan Bělina', 'Petr Ospálek', 'Petr Erlebach', 'Jan Winzig',
        'Václav Hutník', 'Vít Hrachový', 'Ondřej Paprskář', 'Josef Rydlo',
        'Jan Zajíc', 'Roman Král', 'Matěj Palka', 'David Smyk Vorel',
        'Honza Sax', 'Daniel Kocur', 'Novotný Radek', 'Apollinaire',
    ],
};

// ---------------------------------------------------------------------------
// Heslo / režim úprav
//
// Jedno heslo (KUNDO_DELETE_PASSWORD na serveru) odemyká zakládání, úpravy i
// mazání. Čtení je veřejné – kdo heslo nezná, vidí turnaj jen pro čtení.
// Heslo se po odemčení pamatuje v localStorage (přežije F5 i auto-refresh).
// ---------------------------------------------------------------------------
const PW_KEY = 'kundoPw';

function getPw() {
    try { return localStorage.getItem(PW_KEY) || ''; } catch { return ''; }
}
function setPw(v) {
    try { localStorage.setItem(PW_KEY, v); } catch {}
}
function clearPw() {
    try { localStorage.removeItem(PW_KEY); } catch {}
}
function unlocked() { return !!getPw(); }

// Zareaguje na odmítnuté heslo (403): zamkne a oznámí.
function handleAuthError(e) {
    if (e && e.code === 403) {
        clearPw();
        updateLockButton();
        toast('Špatné heslo – režim jen pro čtení');
        if (current) render();
        return true;
    }
    return false;
}

// ---------------------------------------------------------------------------
// API klient (zápisy posílají heslo v hlavičce x-kundo-password)
// ---------------------------------------------------------------------------
function writeHeaders(extra) {
    return Object.assign({ 'x-kundo-password': getPw() }, extra || {});
}

async function writeError(res, fallback) {
    let msg = fallback;
    try { msg = (await res.json()).error || msg; } catch {}
    const e = new Error(msg); e.code = res.status; throw e;
}

const api = {
    async list() {
        const res = await fetch('/api/tournaments');
        if (!res.ok) throw new Error('list failed');
        return res.json();
    },
    async get(id) {
        const res = await fetch('/api/tournaments/' + encodeURIComponent(id));
        if (res.status === 404) return null;
        if (!res.ok) throw new Error('get failed');
        return res.json();
    },
    async create(t) {
        const res = await fetch('/api/tournaments', {
            method: 'POST',
            headers: writeHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(t),
        });
        if (!res.ok) return writeError(res, 'Nepodařilo se vytvořit turnaj');
        return res.json();
    },
    async save(id, t) {
        const res = await fetch('/api/tournaments/' + encodeURIComponent(id), {
            method: 'PUT',
            headers: writeHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(t),
        });
        if (!res.ok) return writeError(res, 'Nepodařilo se uložit');
        return res.json();
    },
    async remove(id) {
        const res = await fetch('/api/tournaments/' + encodeURIComponent(id), {
            method: 'DELETE',
            headers: writeHeaders(),
        });
        if (!res.ok) return writeError(res, 'Nepodařilo se smazat');
        return res.json();
    },
};

// ---------------------------------------------------------------------------
// Stav
// ---------------------------------------------------------------------------
let current = null;       // aktuálně otevřený turnaj
let saveTimer = null;     // debounce pro ukládání
let pollTimer = null;     // auto-refresh (read-only diváci)

// ---------------------------------------------------------------------------
// Zámek úprav (tlačítko v horní liště)
// ---------------------------------------------------------------------------
function updateLockButton() {
    const btn = document.getElementById('lockToggle');
    if (!btn) return;
    if (unlocked()) {
        btn.textContent = '🔓 Úpravy odemčené – zamknout';
        btn.classList.add('unlocked');
    } else {
        btn.textContent = '🔒 Jen pro čtení – odemknout úpravy';
        btn.classList.remove('unlocked');
    }
}

function toggleLock() {
    if (unlocked()) {
        clearPw();
        toast('Zamčeno (jen pro čtení)');
    } else {
        const pw = prompt('Zadej heslo pro úpravy:');
        if (!pw) return;
        setPw(pw);
        toast('Úpravy odemčené');
    }
    updateLockButton();
    // Překreslit + přepnout auto-refresh podle stavu.
    if (current) {
        render();
        if (unlocked()) stopPolling(); else startPolling();
    }
}

// ---------------------------------------------------------------------------
// Auto-refresh: diváci (jen pro čtení) vidí změny každých 10 s.
// Při odemčených úpravách se nerefreshuje, aby se editorovi nepřepsalo zadané.
// ---------------------------------------------------------------------------
function startPolling() {
    stopPolling();
    pollTimer = setInterval(async () => {
        if (!current || !current.id) return;
        if (unlocked()) return;           // editor: nepřepisovat
        if (document.hidden) return;      // skrytá záložka: nech být
        if (!location.hash.includes('/t/')) return;
        try {
            const fresh = await api.get(current.id);
            if (fresh) { current = fresh; render(); }
        } catch { /* ignoruj dočasné chyby sítě */ }
    }, 10000);
}
function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

// ---------------------------------------------------------------------------
// Tvorba turnaje (skupiny + pavouk)
// ---------------------------------------------------------------------------
// groupRosters = pole 4 polí jmen (jedno pole = jedna skupina).
// Každá skupina může mít 3 nebo 4 hráče (max 4 kvůli 4 barvám).
function buildTournament(name, discipline, groupRosters) {
    const players = [];
    let nextId = 0;

    const groups = groupRosters.map((names, groupIdx) => {
        const groupPlayers = names
            .map(n => n.trim())
            .filter(Boolean)
            .slice(0, COLORS.length) // max 4 hráči na skupinu
            .map((nm) => {
                nextId += 1;
                const p = { id: nextId, name: nm };
                players.push(p);
                return p;
            });
        return createGroup(groupIdx + 1, groupPlayers);
    });

    return {
        name: name.trim(),
        discipline: discipline === 'puklir' ? 'puklir' : 'mec',
        players,
        groups,
        bracket: createBracket(),
        winner: null,
    };
}

// Vytvoří jednu skupinu (3–4 hráči): hráči s barvami + zápasy každý s každým
// v pořadí, aby stejný hráč nehrál dva zápasy hned po sobě.
function createGroup(id, groupPlayers) {
    const group = {
        id,
        players: groupPlayers.map((p, idx) => ({ id: p.id, name: p.name, color: COLORS[idx] })),
        matches: [],
    };

    // Zápasy: každý s každým (4 hráči → 6 zápasů, 3 hráči → 3 zápasy).
    const matches = [];
    for (let j = 0; j < groupPlayers.length; j++) {
        for (let k = j + 1; k < groupPlayers.length; k++) {
            matches.push({
                j, k,
                player1Id: groupPlayers[j].id,
                player1Name: groupPlayers[j].name,
                player1Color: COLORS[j],
                player2Id: groupPlayers[k].id,
                player2Name: groupPlayers[k].name,
                player2Color: COLORS[k],
                score1: 0, score2: 0,
                points1: 0, points2: 0,
                winner: null,
            });
        }
    }

    // Seřazení tak, aby stejný hráč nehrál dva zápasy hned po sobě.
    const ordered = [];
    const remaining = [...matches];
    remaining.sort((a, b) => Math.abs(b.j - b.k) - Math.abs(a.j - a.k));
    if (remaining.length) ordered.push(remaining.shift());

    while (remaining.length > 0) {
        let bestIdx = 0, bestScore = -2;
        remaining.forEach((match, idx) => {
            const last = ordered[ordered.length - 1];
            const common = (match.j === last.j || match.j === last.k ? 1 : 0) +
                           (match.k === last.j || match.k === last.k ? 1 : 0);
            if (-common > bestScore) { bestScore = -common; bestIdx = idx; }
        });
        ordered.push(remaining[bestIdx]);
        remaining.splice(bestIdx, 1);
    }

    group.matches = ordered;
    return group;
}

function createBracket() {
    const sizes = [8, 4, 2, 1];
    const titles = ['Osmifinále', 'Čtvrtfinále', 'Semifinále', 'Finále'];
    return {
        rounds: titles.map((title, i) => ({
            title,
            matches: Array.from({ length: sizes[i] }, () => ({ player1: null, player2: null, winner: null })),
        })),
    };
}

// ---------------------------------------------------------------------------
// Ukládání (perzistentní, sdílené)
// ---------------------------------------------------------------------------
function scheduleSave() {
    if (!current || !current.id) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
        try {
            await api.save(current.id, current);
            toast('Uloženo');
        } catch (e) {
            if (handleAuthError(e)) return;
            toast('Chyba ukládání!');
            console.error(e);
        }
    }, 400);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
function showView(id) {
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    document.getElementById(id).classList.remove('hidden');
}

async function route() {
    const hash = location.hash || '#/';
    const parts = hash.replace(/^#\/?/, '').split('/'); // "" | "new" | "t/<id>"

    if (parts[0] === 'new') {
        return renderNew();
    }
    if (parts[0] === 't' && parts[1]) {
        return renderTournament(decodeURIComponent(parts[1].split('-')[0]));
    }
    return renderHome();
}

// ---------------------------------------------------------------------------
// HOME - seznam turnajů
// ---------------------------------------------------------------------------
async function renderHome() {
    current = null;
    stopPolling();
    showView('view-home');
    const listEl = document.getElementById('tournamentList');
    listEl.innerHTML = '<div class="empty-state">Načítám…</div>';

    let items;
    try {
        items = await api.list();
    } catch (e) {
        listEl.innerHTML = '<div class="empty-state">Nepodařilo se načíst turnaje.</div>';
        return;
    }

    if (!items.length) {
        listEl.innerHTML = '<div class="empty-state">Zatím žádné turnaje. Vytvoř první kliknutím na „➕ Nový turnaj“.</div>';
        return;
    }

    listEl.innerHTML = '';
    items.forEach(it => {
        const disc = DISCIPLINES[it.discipline] || DISCIPLINES.mec;
        const item = document.createElement('div');
        item.className = 'tournament-item';

        const name = document.createElement('div');
        name.className = 't-name';
        name.textContent = it.name;
        name.onclick = () => { location.hash = tournamentHash(it); };
        item.appendChild(name);

        const badge = document.createElement('span');
        badge.className = 'badge ' + it.discipline;
        badge.textContent = disc.icon + ' ' + disc.label;
        item.appendChild(badge);

        if (it.createdAt) {
            const meta = document.createElement('div');
            meta.className = 't-meta';
            meta.textContent = 'Vytvořeno ' + new Date(it.createdAt).toLocaleString('cs-CZ');
            item.appendChild(meta);
        }

        const actions = document.createElement('div');
        actions.className = 't-actions';
        const open = document.createElement('a');
        open.className = 'btn';
        open.textContent = 'Otevřít';
        open.href = tournamentHash(it);
        actions.appendChild(open);
        item.appendChild(actions);

        listEl.appendChild(item);
    });
}

function slugify(name) {
    return (name || '')
        .toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
}

function tournamentHash(t) {
    const slug = slugify(t.name);
    return '#/t/' + encodeURIComponent(t.id) + (slug ? '-' + slug : '');
}

// ---------------------------------------------------------------------------
// NEW - formulář nového turnaje
// ---------------------------------------------------------------------------
const GROUP_COUNT = 4;

function renderNew() {
    current = null;
    stopPolling();
    showView('view-new');
    const form = document.getElementById('newForm');
    const nameInput = document.getElementById('tName');
    const groupsWrap = document.getElementById('tGroups');

    // Postav 4 bloky skupin (každý s textareou na jména, jedno na řádek).
    groupsWrap.innerHTML = '';
    const areas = [];
    for (let i = 0; i < GROUP_COUNT; i++) {
        const block = document.createElement('div');
        block.className = 'group-input';

        const h = document.createElement('h4');
        h.textContent = 'Skupina ' + (i + 1);
        block.appendChild(h);

        const ta = document.createElement('textarea');
        ta.spellcheck = false;
        ta.setAttribute('data-group', String(i));
        ta.placeholder = '3–4 hráči, jeden na řádek';
        block.appendChild(ta);

        groupsWrap.appendChild(block);
        areas.push(ta);
    }

    // Předvyplní skupiny podle disciplíny (po 4 jménech do každé skupiny).
    function fillRoster() {
        const disc = form.elements['discipline'].value;
        const roster = DEFAULT_ROSTERS[disc] || [];
        areas.forEach((ta, i) => {
            ta.value = roster.slice(i * 4, i * 4 + 4).join('\n');
        });
    }

    form.querySelectorAll('input[name="discipline"]').forEach(r => {
        r.onchange = fillRoster;
    });
    nameInput.value = '';
    fillRoster();
    nameInput.focus();

    form.onsubmit = async (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) { nameInput.focus(); return; }
        const discipline = form.elements['discipline'].value;
        const groupRosters = areas.map(ta =>
            ta.value.split('\n').map(s => s.trim()).filter(Boolean)
        );

        const total = groupRosters.reduce((n, g) => n + g.length, 0);
        if (total === 0) { toast('Přidej aspoň jednoho hráče'); return; }

        // Zakládání turnaje vyžaduje heslo. Když ještě není, zeptej se.
        if (!unlocked()) {
            const pw = prompt('Zadej heslo pro vytvoření turnaje:');
            if (!pw) return;
            setPw(pw);
            updateLockButton();
        }

        const t = buildTournament(name, discipline, groupRosters);
        try {
            const created = await api.create(t);
            toast('Turnaj vytvořen');
            location.hash = tournamentHash(created);
        } catch (err) {
            if (handleAuthError(err)) return;
            toast(err.message || 'Nepodařilo se vytvořit turnaj');
            console.error(err);
        }
    };
}

// ---------------------------------------------------------------------------
// TOURNAMENT - zobrazení jednoho turnaje (celá obrazovka)
// ---------------------------------------------------------------------------
async function renderTournament(id) {
    showView('view-tournament');
    document.getElementById('disciplineGroups').innerHTML = '';
    document.getElementById('bracketContent').innerHTML = '';
    document.getElementById('rankingContent').innerHTML = '';
    document.getElementById('disciplineTitle').textContent = 'Načítám…';

    let t;
    try {
        t = await api.get(id);
    } catch (e) {
        document.getElementById('disciplineTitle').textContent = 'Chyba načítání';
        return;
    }
    if (!t) {
        document.getElementById('disciplineTitle').textContent = 'Turnaj nenalezen';
        setTimeout(() => { location.hash = '#/'; }, 1200);
        return;
    }

    current = t;
    render();
    if (unlocked()) stopPolling(); else startPolling();
}

function render() {
    if (!current) return;
    const disc = DISCIPLINES[current.discipline] || DISCIPLINES.mec;
    document.getElementById('disciplineTitle').textContent = `${disc.icon} ${current.name} — ${disc.label}`;
    document.title = `${current.name} — Turnaj KUNDO`;
    const banner = document.getElementById('readOnlyBanner');
    if (banner) banner.classList.toggle('hidden', unlocked());
    renderGroups();
    renderBracket();
    updateRanking();
    renderWinner();
}

// ---------------------------------------------------------------------------
// Skupiny
// ---------------------------------------------------------------------------
function renderGroups() {
    const container = document.getElementById('disciplineGroups');
    container.innerHTML = '';

    const colorMap = { red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#eab308' };

    current.groups.forEach((group, groupIdx) => {
        const groupEl = document.createElement('div');
        groupEl.className = 'group';

        const headerEl = document.createElement('div');
        headerEl.className = 'group-header';
        headerEl.style.display = 'flex';
        headerEl.style.alignItems = 'center';
        const colorBars = group.players.map(p =>
            `<span style="flex:1; padding:5px; text-align:center; background:${colorMap[p.color]}; color:white; border-right:1px solid white;">${escapeHtml(p.name)}</span>`
        ).join('');
        headerEl.innerHTML = `<strong style="color:#333; margin-right:10px;">Skupina ${group.id}</strong>${colorBars}`;
        groupEl.appendChild(headerEl);

        const contentEl = document.createElement('div');
        contentEl.className = 'group-content';

        const tableEl = document.createElement('table');
        tableEl.className = 'match-table';

        const headerRow = tableEl.createTHead().insertRow();
        ['Barva 1', 'Skóre', 'Barva 2', 'Body 1', 'Body 2'].forEach(col => {
            const th = document.createElement('th');
            th.textContent = col;
            headerRow.appendChild(th);
        });

        const tbody = tableEl.createTBody();
        group.matches.forEach((match, matchIdx) => {
            const row = tbody.insertRow();

            let td = row.insertCell();
            td.className = `player-name ${match.player1Color}`;
            td.textContent = match.player1Name;

            td = row.insertCell();
            td.className = 'score-cell';
            if (unlocked()) {
                td.appendChild(buildScoreControls(groupIdx, matchIdx, match, row));
            } else {
                td.textContent = `${match.score1} : ${match.score2}`;
            }

            td = row.insertCell();
            td.className = `player-name ${match.player2Color}`;
            td.textContent = match.player2Name;

            td = row.insertCell();
            td.className = `result-cell ${match.player1Color}`;
            td.textContent = match.points1;
            if (unlocked()) {
                td.onclick = () => toggleWinner(groupIdx, matchIdx, match.player1Id);
            } else {
                td.style.cursor = 'default';
            }

            td = row.insertCell();
            td.className = `result-cell ${match.player2Color}`;
            td.textContent = match.points2;
            if (unlocked()) {
                td.onclick = () => toggleWinner(groupIdx, matchIdx, match.player2Id);
            } else {
                td.style.cursor = 'default';
            }
        });

        contentEl.appendChild(tableEl);
        groupEl.appendChild(contentEl);
        container.appendChild(groupEl);
    });
}

function buildScoreControls(groupIdx, matchIdx, match, row) {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.gap = '4px';
    wrap.style.justifyContent = 'center';
    wrap.style.alignItems = 'center';

    const makeGroup = (field, initial, onEnter) => {
        const g = document.createElement('div');
        g.style.display = 'flex';
        g.style.gap = '2px';
        g.style.alignItems = 'center';

        const minus = document.createElement('button');
        minus.textContent = '-';
        minus.style.padding = '2px 6px';
        minus.style.minWidth = '24px';
        minus.onclick = (e) => { e.preventDefault(); input.value = Math.max(0, (parseInt(input.value) || 0) - 1); updateScore(groupIdx, matchIdx, field, input.value); };

        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.value = initial;
        input.addEventListener('change', () => updateScore(groupIdx, matchIdx, field, input.value));
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); updateScore(groupIdx, matchIdx, field, input.value); onEnter(); }
        });

        const plus = document.createElement('button');
        plus.textContent = '+';
        plus.style.padding = '2px 6px';
        plus.style.minWidth = '24px';
        plus.onclick = (e) => { e.preventDefault(); input.value = (parseInt(input.value) || 0) + 1; updateScore(groupIdx, matchIdx, field, input.value); };

        g.appendChild(minus);
        g.appendChild(input);
        g.appendChild(plus);
        return { g, input };
    };

    const second = makeGroup('score2', match.score2, () => {
        const nextRow = row.nextElementSibling;
        if (nextRow) { const n = nextRow.querySelector('.score-cell input'); if (n) n.focus(); }
    });
    const first = makeGroup('score1', match.score1, () => second.input.focus());

    wrap.appendChild(first.g);
    const colon = document.createElement('span');
    colon.textContent = ':';
    wrap.appendChild(colon);
    wrap.appendChild(second.g);
    return wrap;
}

function updateScore(groupIdx, matchIdx, field, value) {
    const match = current.groups[groupIdx].matches[matchIdx];
    const score = parseInt(value) || 0;
    if (field === 'score1') match.score1 = score; else match.score2 = score;

    if (match.score1 > match.score2) { match.points1 = 3; match.points2 = 0; }
    else if (match.score1 < match.score2) { match.points1 = 0; match.points2 = 3; }
    else if (match.score1 === match.score2 && match.score1 > 0) { match.points1 = 1; match.points2 = 1; }
    else { match.points1 = 0; match.points2 = 0; }

    scheduleSave();
    render();
}

function toggleWinner(groupIdx, matchIdx, playerId) {
    const match = current.groups[groupIdx].matches[matchIdx];
    match.winner = (match.winner === playerId) ? null : playerId;
    scheduleSave();
    render();
}

// ---------------------------------------------------------------------------
// Pavouk
// ---------------------------------------------------------------------------
function renderBracket() {
    const container = document.getElementById('bracketContent');
    container.innerHTML = '';

    const bracket = document.createElement('div');
    bracket.className = 'bracket';

    current.bracket.rounds.forEach((round, roundIdx) => {
        const roundEl = document.createElement('div');
        roundEl.className = 'bracket-round';

        const titleEl = document.createElement('div');
        titleEl.className = 'bracket-round-title';
        titleEl.textContent = round.title;
        roundEl.appendChild(titleEl);

        if (roundIdx === 0) {
            for (let i = 0; i < round.matches.length; i += 2) {
                const pairEl = document.createElement('div');
                pairEl.className = 'match-pair';
                pairEl.appendChild(createMatchElement(round.matches[i], i, roundIdx));
                if (i + 1 < round.matches.length) {
                    pairEl.appendChild(createMatchElement(round.matches[i + 1], i + 1, roundIdx));
                }
                roundEl.appendChild(pairEl);
            }
        } else {
            round.matches.forEach((match, matchIdx) => {
                const matchEl = createMatchElement(match, matchIdx, roundIdx);
                if (roundIdx === 1) matchEl.style.marginTop = (matchIdx === 0 ? 0 : 58) + 'px';
                else if (roundIdx === 2) matchEl.style.marginTop = (matchIdx === 0 ? 15 : 150) + 'px';
                else if (roundIdx === 3) matchEl.style.marginTop = '50px';
                roundEl.appendChild(matchEl);
            });
        }

        bracket.appendChild(roundEl);
    });

    container.appendChild(bracket);
}

function playerColor(playerId) {
    for (const group of current.groups) {
        const p = group.players.find(pp => pp.id === playerId);
        if (p) return p.color;
    }
    return 'gray';
}

function createMatchElement(match, matchIdx, roundIdx) {
    const matchEl = document.createElement('div');
    matchEl.className = 'match-box';

    const p1 = current.players.find(p => p.id === match.player1);
    const p2 = current.players.find(p => p.id === match.player2);

    matchEl.appendChild(buildBracketPlayer(p1, match, match.player1, 1, matchIdx, roundIdx));
    matchEl.appendChild(buildBracketPlayer(p2, match, match.player2, 2, matchIdx, roundIdx));
    return matchEl;
}

function buildBracketPlayer(player, match, playerId, position, matchIdx, roundIdx) {
    const canEdit = unlocked();
    const el = document.createElement('div');
    el.className = `match-player ${player ? playerColor(player.id) : 'gray'} ${match.winner === playerId && playerId != null ? 'winner' : ''}`;
    el.style.cursor = canEdit ? 'pointer' : 'default';
    el.style.position = 'relative';

    if (player) {
        const nameEl = document.createElement('span');
        nameEl.textContent = player.name;
        nameEl.style.overflow = 'hidden';
        nameEl.style.whiteSpace = 'nowrap';
        nameEl.style.textOverflow = 'ellipsis';
        nameEl.style.flex = '1';
        el.appendChild(nameEl);

        if (roundIdx === 3 && canEdit) {
            const cup = document.createElement('span');
            cup.textContent = '🏆';
            cup.style.cursor = 'pointer';
            cup.style.marginLeft = '4px';
            cup.style.fontSize = '14px';
            cup.onclick = (e) => { e.stopPropagation(); selectWinner(player.name); };
            el.appendChild(cup);
        }
    } else {
        el.textContent = '-';
        el.style.color = '#999';
    }

    if (canEdit) {
        el.onclick = (e) => { e.stopPropagation(); openPlayerSelector(roundIdx, matchIdx, position, el); };
    }
    return el;
}

function selectWinner(winnerName) {
    current.winner = winnerName;
    scheduleSave();
    renderWinner();
}

// Výběr hráče do pavouka
function openPlayerSelector(roundIdx, matchIdx, position, element) {
    const match = current.bracket.rounds[roundIdx].matches[matchIdx];
    const availablePlayers = current.players.slice();

    const inputField = document.createElement('input');
    inputField.type = 'text';
    inputField.placeholder = 'Jméno…';
    inputField.style.width = '100%';
    inputField.style.padding = '4px 6px';
    inputField.style.border = '2px solid #3b82f6';
    inputField.style.boxSizing = 'border-box';
    inputField.style.fontSize = '12px';
    inputField.style.backgroundColor = 'white';
    inputField.style.color = 'black';

    const originalContent = element.innerHTML;
    element.innerHTML = '';
    element.appendChild(inputField);

    const suggestions = document.createElement('div');
    Object.assign(suggestions.style, {
        position: 'absolute', top: '100%', left: '0', right: '0', backgroundColor: 'white',
        border: '1px solid #ddd', borderTop: 'none', borderRadius: '0 0 4px 4px',
        maxHeight: '200px', overflowY: 'auto', display: 'none', zIndex: '10001',
    });
    element.appendChild(suggestions);

    let selectedIndex = -1;

    const closeInput = (e) => {
        if (e.target !== inputField && !element.contains(e.target)) {
            inputField.remove();
            suggestions.remove();
            element.innerHTML = originalContent;
            // obnovit interaktivitu (innerHTML ztratí listenery) -> překreslit
            document.removeEventListener('click', closeInput);
            renderBracket();
        }
    };

    function selectPlayer(player) {
        if (position === 1) match.player1 = player.id; else match.player2 = player.id;
        inputField.remove();
        suggestions.remove();
        document.removeEventListener('click', closeInput);
        scheduleSave();
        renderBracket();
    }

    function showSuggestions(searchText) {
        suggestions.innerHTML = '';
        const filtered = !searchText.trim()
            ? availablePlayers
            : availablePlayers.filter(p => p.name.toLowerCase().includes(searchText.toLowerCase()));
        if (!filtered.length) { suggestions.style.display = 'none'; return; }
        suggestions.style.display = 'block';
        selectedIndex = -1;
        filtered.forEach(player => {
            const opt = document.createElement('div');
            opt.setAttribute('data-player-id', player.id);
            Object.assign(opt.style, { padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #eee', color: '#333' });
            opt.textContent = player.name;
            opt.onmouseover = () => { opt.style.backgroundColor = '#e0e0e0'; };
            opt.onmouseout = () => { opt.style.backgroundColor = 'white'; };
            opt.onclick = (e) => { e.stopPropagation(); selectPlayer(player); };
            suggestions.appendChild(opt);
        });
    }

    function highlight(index) {
        const opts = Array.from(suggestions.querySelectorAll('[data-player-id]'));
        opts.forEach((opt, i) => {
            const on = i === index;
            opt.style.backgroundColor = on ? '#3b82f6' : 'white';
            opt.style.color = on ? 'white' : '#333';
            opt.style.fontWeight = on ? 'bold' : 'normal';
        });
    }

    inputField.addEventListener('input', (e) => {
        showSuggestions(e.target.value);
        const text = e.target.value.trim();
        if (text.length > 0) {
            const starts = availablePlayers.filter(p => p.name.toLowerCase().startsWith(text.toLowerCase()));
            if (starts.length === 1) {
                inputField.value = starts[0].name;
                inputField.setSelectionRange(text.length, starts[0].name.length);
            } else if (starts.length > 1) {
                const prefix = commonPrefix(starts.map(p => p.name));
                if (prefix.length > text.length) {
                    inputField.value = prefix;
                    inputField.setSelectionRange(text.length, prefix.length);
                }
            }
        }
    });

    inputField.addEventListener('keydown', (e) => {
        const opts = Array.from(suggestions.querySelectorAll('[data-player-id]'));
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (opts.length) { selectedIndex = Math.min(selectedIndex + 1, opts.length - 1); highlight(selectedIndex); }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (opts.length) { selectedIndex = Math.max(selectedIndex - 1, -1); highlight(selectedIndex); }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            let pick = null;
            if (selectedIndex >= 0 && opts[selectedIndex]) pick = opts[selectedIndex];
            else if (opts.length === 1) pick = opts[0];
            if (pick) {
                const found = availablePlayers.find(p => p.id == pick.getAttribute('data-player-id'));
                if (found) selectPlayer(found);
            }
        } else if (e.key === 'Escape') {
            inputField.remove();
            suggestions.remove();
            document.removeEventListener('click', closeInput);
            renderBracket();
        }
    });

    inputField.focus();
    showSuggestions('');
    setTimeout(() => document.addEventListener('click', closeInput), 0);
}

function commonPrefix(strings) {
    if (!strings.length) return '';
    let prefix = '';
    for (let i = 0; i < strings[0].length; i++) {
        const ch = strings[0][i];
        if (strings.every(s => s[i] === ch)) prefix += ch; else break;
    }
    return prefix;
}

// ---------------------------------------------------------------------------
// Vítěz + žebříček
// ---------------------------------------------------------------------------
function renderWinner() {
    const el = document.getElementById('winnersDisplay');
    const disc = DISCIPLINES[current.discipline] || DISCIPLINES.mec;
    if (current.winner) {
        el.innerHTML = `${disc.icon} Vítěz (${disc.label}): <span style="color:#d63031; font-size:28px;">${escapeHtml(current.winner)}</span>`;
    } else {
        el.innerHTML = '<span style="color:#999; font-size:16px; font-weight:normal;">Klikni na pohár 🏆 vedle jména finalisty pro určení vítěze.</span>';
    }
}

function updateRanking() {
    const container = document.getElementById('rankingContent');
    container.innerHTML = '';

    const ranking = calculateRanking(current);

    const listEl = document.createElement('div');
    listEl.className = 'ranking-list';

    ranking.forEach((entry, idx) => {
        const itemEl = document.createElement('div');
        itemEl.className = `ranking-item ${entry.color}`;

        const numEl = document.createElement('div');
        numEl.className = 'ranking-number';
        numEl.textContent = idx + 1;
        itemEl.appendChild(numEl);

        const nameEl = document.createElement('div');
        nameEl.className = 'ranking-name';
        nameEl.textContent = entry.name;
        itemEl.appendChild(nameEl);

        const pointsEl = document.createElement('div');
        pointsEl.className = 'ranking-points';
        pointsEl.textContent = entry.points + ' bodů';
        itemEl.appendChild(pointsEl);

        listEl.appendChild(itemEl);
    });

    container.appendChild(listEl);
}

function calculateRanking(tournament) {
    const playerPoints = {};
    tournament.groups.forEach(group => {
        group.matches.forEach(match => {
            if (!playerPoints[match.player1Id]) playerPoints[match.player1Id] = { id: match.player1Id, name: match.player1Name, color: match.player1Color, points: 0 };
            if (!playerPoints[match.player2Id]) playerPoints[match.player2Id] = { id: match.player2Id, name: match.player2Name, color: match.player2Color, points: 0 };
            playerPoints[match.player1Id].points += match.points1;
            playerPoints[match.player2Id].points += match.points2;
        });
    });
    return Object.values(playerPoints).sort((a, b) => b.points - a.points);
}

// ---------------------------------------------------------------------------
// Akce turnaje
// ---------------------------------------------------------------------------
async function deleteTournament() {
    if (!current) return;
    if (!unlocked()) { toast('Nejdřív odemkni úpravy heslem'); return; }
    if (!confirm(`Smazat turnaj „${current.name}“? Tato akce je nevratná.`)) return;
    try {
        await api.remove(current.id);
        toast('Turnaj smazán');
        location.hash = '#/';
    } catch (e) {
        if (handleAuthError(e)) return;
        toast(e.message || 'Nepodařilo se smazat');
        console.error(e);
    }
}

function copyShareLink() {
    const url = location.origin + '/' + tournamentHash(current);
    const done = () => toast('Odkaz zkopírován');
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(() => prompt('Odkaz:', url));
    } else {
        prompt('Odkaz:', url);
    }
}

// ---------------------------------------------------------------------------
// Export do Excelu (jedna disciplína)
// ---------------------------------------------------------------------------
function exportToExcel() {
    if (!current) return;
    const disc = DISCIPLINES[current.discipline] || DISCIPLINES.mec;
    const wb = XLSX.utils.book_new();

    // Skupiny
    const groupsData = [[`${disc.label.toUpperCase()} — ${current.name}`], ['BODY V KOLECH'], []];
    current.groups.forEach(group => {
        groupsData.push([`Skupina ${group.id}`]);
        groupsData.push(['Hráč 1', 'Skóre 1', 'Skóre 2', 'Hráč 2', 'Body 1', 'Body 2']);
        group.matches.forEach(m => groupsData.push([m.player1Name, m.score1, m.score2, m.player2Name, m.points1, m.points2]));
        groupsData.push([]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(groupsData), 'Skupiny');

    // Pavouk
    const bracketData = [[`${disc.label.toUpperCase()} — POSTUP V PAVOUKU`], []];
    current.bracket.rounds.forEach(round => {
        bracketData.push([round.title]);
        bracketData.push(['Hráč 1', 'Hráč 2', 'Vítěz']);
        round.matches.forEach(m => {
            const p1 = current.players.find(p => p.id === m.player1);
            const p2 = current.players.find(p => p.id === m.player2);
            const w = current.players.find(p => p.id === m.winner);
            bracketData.push([p1 ? p1.name : '-', p2 ? p2.name : '-', w ? w.name : '-']);
        });
        bracketData.push([]);
    });
    bracketData.push(['VÍTĚZ TURNAJE']);
    bracketData.push([current.winner || '-']);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bracketData), 'Pavouk');

    // Žebříček
    const rankingData = [[`${disc.label.toUpperCase()} — FINÁLNÍ ŽEBŘÍČEK`], [], ['Pořadí', 'Jméno', 'Body']];
    calculateRanking(current).forEach((e, idx) => rankingData.push([idx + 1, e.name, e.points]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rankingData), 'Žebříček');

    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
    XLSX.writeFile(wb, `turnaj_${slugify(current.name) || 'kundo'}_${stamp}.xlsx`);
}

// ---------------------------------------------------------------------------
// Pomocné
// ---------------------------------------------------------------------------
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastTimer = null;
function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
const lockBtn = document.getElementById('lockToggle');
if (lockBtn) lockBtn.onclick = toggleLock;
updateLockButton();

window.addEventListener('hashchange', route);
route();

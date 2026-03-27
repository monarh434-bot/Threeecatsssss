(() => {
  const { supabaseUrl, supabaseAnonKey, targetScore, queuePollMs, stateSyncMs, defaultElo, defaultCoins } = window.APP_CONFIG;
  const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey);

  const skins = [
    { id: 'blaze', name: 'Blaze', emoji: '😺', role: 'быстрый нападающий', rarity: 'rare', colorA: '#ffd25e', colorB: '#ff8b38' },
    { id: 'pixel', name: 'Pixel', emoji: '🐱', role: 'баланс', rarity: 'starter', colorA: '#7ad7ff', colorB: '#5b93ff' },
    { id: 'misty', name: 'Misty', emoji: '🐯', role: 'контроль шайбы', rarity: 'epic', colorA: '#ffae72', colorB: '#ff669e' },
    { id: 'nova', name: 'Nova', emoji: '😸', role: 'агрессивный форвард', rarity: 'epic', colorA: '#9bf0b8', colorB: '#4dcf85' },
    { id: 'shadow', name: 'Shadow', emoji: '🐈', role: 'защитник', rarity: 'rare', colorA: '#b98cff', colorB: '#7d5cff' },
    { id: 'snow', name: 'Snow', emoji: '😽', role: 'ледяной технарь', rarity: 'legend', colorA: '#ffffff', colorB: '#8ecbff' }
  ];

  const els = {
    screens: [...document.querySelectorAll('.screen')],
    navBtns: [...document.querySelectorAll('[data-nav]')],
    playerElo: document.getElementById('playerElo'),
    playerCoins: document.getElementById('playerCoins'),
    selectedSkinPreview: document.getElementById('selectedSkinPreview'),
    selectedSkinName: document.getElementById('selectedSkinName'),
    skinsGrid: document.getElementById('skinsGrid'),
    leaderboardList: document.getElementById('leaderboardList'),
    leaderboardPlayerElo: document.getElementById('leaderboardPlayerElo'),
    leaderboardWins: document.getElementById('leaderboardWins'),
    lastResultLabel: document.getElementById('lastResultLabel'),
    queueStatusLabel: document.getElementById('queueStatusLabel'),
    matchmakingStatus: document.getElementById('matchmakingStatus'),
    searchWindowLabel: document.getElementById('searchWindowLabel'),
    profileIdLabel: document.getElementById('profileIdLabel'),
    playerNameInput: document.getElementById('playerNameInput'),
    soundEnabledToggle: document.getElementById('soundEnabledToggle'),
    vibrationToggle: document.getElementById('vibrationToggle'),
    saveProfileBtn: document.getElementById('saveProfileBtn'),
    startBotMatchBtn: document.getElementById('startBotMatchBtn'),
    startTrainingBtn: document.getElementById('startTrainingBtn'),
    startMatchmakingBtn: document.getElementById('startMatchmakingBtn'),
    cancelMatchmakingBtn: document.getElementById('cancelMatchmakingBtn'),
    exitGameBtn: document.getElementById('exitGameBtn'),
    gameModeTitle: document.getElementById('gameModeTitle'),
    gameSubtitle: document.getElementById('gameSubtitle'),
    leftName: document.getElementById('leftName'),
    rightName: document.getElementById('rightName'),
    leftElo: document.getElementById('leftElo'),
    rightElo: document.getElementById('rightElo'),
    leftAvatar: document.getElementById('leftAvatar'),
    rightAvatar: document.getElementById('rightAvatar'),
    leftScore: document.getElementById('leftScore'),
    rightScore: document.getElementById('rightScore'),
    overlayMessage: document.getElementById('overlayMessage'),
    canvas: document.getElementById('gameCanvas')
  };

  const ctx = els.canvas.getContext('2d');
  const STORAGE_KEY = 'cat_hockey_profile_v2';

  let profile = loadProfile();
  let channel = null;
  let queueInterval = null;
  let currentMatch = null;
  let syncTimer = null;
  let soundCtx = null;

  const game = {
    running: false,
    mode: 'bot',
    isHost: true,
    playerSide: 'bottom',
    player: null,
    enemy: null,
    playerPrev: null,
    remoteMallet: null,
    puck: null,
    score: { left: 0, right: 0 },
    loopId: null,
    lastTs: 0,
    practiceBoost: 1,
    remoteLastStateAt: 0
  };

  init();

  function init() {
    bindUI();
    renderSkins();
    syncProfileUI();
    showScreen('home');
    ensureProfileOnSupabase();
    loadLeaderboard();
  }

  function loadProfile() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
    const starter = {
      id: crypto.randomUUID(),
      name: `Player_${Math.floor(Math.random() * 9999)}`,
      elo: defaultElo,
      wins: 0,
      losses: 0,
      draws: 0,
      coins: defaultCoins,
      skinId: 'blaze',
      soundEnabled: true,
      vibrationEnabled: true,
      lastResult: 'ещё нет матчей'
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(starter));
    return starter;
  }

  function saveProfile() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    syncProfileUI();
  }

  function selectedSkin() {
    return skins.find(s => s.id === profile.skinId) || skins[0];
  }

  function bindUI() {
    els.navBtns.forEach(btn => btn.addEventListener('click', () => showScreen(btn.dataset.nav)));
    els.saveProfileBtn.addEventListener('click', async () => {
      profile.name = (els.playerNameInput.value || profile.name).trim().slice(0, 18);
      profile.soundEnabled = els.soundEnabledToggle.checked;
      profile.vibrationEnabled = els.vibrationToggle.checked;
      saveProfile();
      await upsertProfile();
      toast('Профиль сохранён');
    });
    els.startBotMatchBtn.addEventListener('click', () => startLocalMatch('bot'));
    els.startTrainingBtn.addEventListener('click', () => startLocalMatch('training'));
    els.startMatchmakingBtn.addEventListener('click', startMatchmaking);
    els.cancelMatchmakingBtn.addEventListener('click', cancelMatchmaking);
    els.exitGameBtn.addEventListener('click', () => {
      stopGameLoop();
      hideOverlay();
      showScreen('play');
      cleanupRealtime();
    });

    setupTouchControls();
    window.addEventListener('beforeunload', cleanupRealtime);
  }

  function syncProfileUI() {
    const skin = selectedSkin();
    els.playerElo.textContent = Math.round(profile.elo);
    els.playerCoins.textContent = profile.coins;
    els.selectedSkinPreview.textContent = skin.emoji;
    els.selectedSkinName.textContent = skin.name;
    els.playerNameInput.value = profile.name;
    els.soundEnabledToggle.checked = profile.soundEnabled;
    els.vibrationToggle.checked = profile.vibrationEnabled;
    els.lastResultLabel.textContent = profile.lastResult;
    els.queueStatusLabel.textContent = currentMatch ? 'матч идёт' : 'не запущен';
    els.matchmakingStatus.textContent = queueInterval ? 'поиск соперника…' : 'не в очереди';
    els.searchWindowLabel.textContent = `±${currentSearchWindow()}`;
    els.profileIdLabel.textContent = profile.id.slice(0, 8);
    els.leaderboardPlayerElo.textContent = Math.round(profile.elo);
    els.leaderboardWins.textContent = profile.wins;
  }

  function renderSkins() {
    els.skinsGrid.innerHTML = skins.map(s => `
      <button class="skin-card ${s.id === profile.skinId ? 'active' : ''}" data-skin="${s.id}" style="background: linear-gradient(180deg, ${hexToRgba(s.colorA, .26)}, rgba(255,255,255,.82));">
        <div class="cat-avatar" style="background: linear-gradient(135deg, ${s.colorA}, ${s.colorB})">${s.emoji}</div>
        <strong>${s.name}</strong>
        <div>${s.role}</div>
        <span class="skin-chip">${s.rarity}</span>
      </button>
    `).join('');
    document.querySelectorAll('[data-skin]').forEach(btn => btn.addEventListener('click', async () => {
      profile.skinId = btn.dataset.skin;
      saveProfile();
      renderSkins();
      await upsertProfile();
    }));
  }

  function showScreen(name) {
    els.screens.forEach(s => s.classList.toggle('active', s.dataset.screen === name));
    document.querySelectorAll('.bottom-nav .nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === name));
    if (name === 'leaderboard') loadLeaderboard();
  }

  async function ensureProfileOnSupabase() {
    try {
      await upsertProfile();
    } catch (e) {
      console.warn('supabase profile init failed', e);
    }
  }

  async function upsertProfile() {
    const skin = selectedSkin();
    const payload = {
      id: profile.id,
      name: profile.name,
      elo: Math.round(profile.elo),
      wins: profile.wins,
      losses: profile.losses,
      draws: profile.draws,
      coins: profile.coins,
      skin_id: skin.id,
      skin_emoji: skin.emoji,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from('player_profiles').upsert(payload);
    if (error) throw error;
  }

  async function loadLeaderboard() {
    try {
      const { data, error } = await supabase
        .from('player_profiles')
        .select('name, elo, wins, skin_emoji')
        .order('elo', { ascending: false })
        .limit(25);
      if (error) throw error;
      els.leaderboardList.innerHTML = (data || []).map((row, idx) => `
        <div class="leaderboard-item">
          <div class="place-badge">${idx + 1}</div>
          <div>
            <strong>${escapeHtml(row.skin_emoji || '😺')} ${escapeHtml(row.name || 'Player')}</strong>
            <div>Побед: ${row.wins ?? 0}</div>
          </div>
          <strong>${row.elo}</strong>
        </div>
      `).join('') || '<div>Пока пусто</div>';
    } catch (e) {
      els.leaderboardList.innerHTML = '<div>Не удалось загрузить рейтинг. Проверь SQL схему и ключи.</div>';
    }
  }

  async function startMatchmaking() {
    if (queueInterval) return;
    showScreen('play');
    await upsertProfile();
    try {
      await supabase.from('matchmaking_queue').delete().eq('player_id', profile.id);
      await supabase.from('matchmaking_queue').insert({ player_id: profile.id, player_name: profile.name, elo: Math.round(profile.elo), skin_id: profile.skinId });
      els.matchmakingStatus.textContent = 'поиск соперника…';
      els.queueStatusLabel.textContent = 'поиск матча…';
      queueInterval = setInterval(tryFindMatch, queuePollMs);
      await tryFindMatch();
    } catch (e) {
      toast('Не удалось войти в очередь');
      console.error(e);
    }
  }

  async function tryFindMatch() {
    const range = currentSearchWindow();
    const min = profile.elo - range;
    const max = profile.elo + range;
    try {
      const { data, error } = await supabase
        .from('matchmaking_queue')
        .select('*')
        .neq('player_id', profile.id)
        .gte('elo', Math.floor(min))
        .lte('elo', Math.ceil(max))
        .order('created_at', { ascending: true })
        .limit(1);
      if (error) throw error;
      if (data && data.length) {
        const opponent = data[0];
        const host = profile.id < opponent.player_id;
        const matchPayload = {
          status: 'live',
          player_one_id: host ? profile.id : opponent.player_id,
          player_two_id: host ? opponent.player_id : profile.id,
          player_one_name: host ? profile.name : opponent.player_name,
          player_two_name: host ? opponent.player_name : profile.name,
          player_one_elo: host ? Math.round(profile.elo) : opponent.elo,
          player_two_elo: host ? opponent.elo : Math.round(profile.elo),
          player_one_skin: host ? profile.skinId : opponent.skin_id,
          player_two_skin: host ? opponent.skin_id : profile.skinId,
          state: defaultMatchState(host ? profile : opponent, host ? opponent : profile),
          host_player_id: host ? profile.id : opponent.player_id
        };
        const { data: inserted, error: insertError } = await supabase.from('matches').insert(matchPayload).select().single();
        if (insertError) throw insertError;
        await supabase.from('matchmaking_queue').delete().in('player_id', [profile.id, opponent.player_id]);
        cancelQueueIntervalOnly();
        await openOnlineMatch(inserted, host ? 'bottom' : 'top');
      }
    } catch (e) {
      console.error('matchmaking poll', e);
    }
  }

  function currentSearchWindow() {
    return queueInterval ? Math.min(400, 50 + Math.floor((Date.now() / 1000) % 7) * 25) : 50;
  }

  async function cancelMatchmaking() {
    cancelQueueIntervalOnly();
    try {
      await supabase.from('matchmaking_queue').delete().eq('player_id', profile.id);
    } catch (e) {
      console.warn(e);
    }
    els.matchmakingStatus.textContent = 'не в очереди';
    els.queueStatusLabel.textContent = 'поиск отменён';
  }

  function cancelQueueIntervalOnly() {
    if (queueInterval) clearInterval(queueInterval);
    queueInterval = null;
    syncProfileUI();
  }

  async function openOnlineMatch(matchRow, playerSide) {
    currentMatch = matchRow;
    showScreen('game');
    startGame('online', {
      playerSide,
      isHost: matchRow.host_player_id === profile.id,
      opponent: {
        name: playerSide === 'bottom' ? matchRow.player_one_id === profile.id ? matchRow.player_two_name : matchRow.player_one_name : matchRow.player_one_id === profile.id ? matchRow.player_two_name : matchRow.player_one_name,
        elo: playerSide === 'bottom' ? matchRow.player_one_id === profile.id ? matchRow.player_two_elo : matchRow.player_one_elo : matchRow.player_one_id === profile.id ? matchRow.player_two_elo : matchRow.player_one_elo,
        skinId: playerSide === 'bottom' ? matchRow.player_one_id === profile.id ? matchRow.player_two_skin : matchRow.player_one_skin : matchRow.player_one_id === profile.id ? matchRow.player_two_skin : matchRow.player_one_skin
      }
    });

    channel = supabase.channel(`match-${matchRow.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${matchRow.id}` }, payload => {
        currentMatch = payload.new;
        applyRemoteMatchState(payload.new);
      })
      .subscribe();

    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(pushOnlineState, stateSyncMs);
  }

  function defaultMatchState(bottomPlayer, topPlayer) {
    return {
      puck: { x: 210, y: 360, vx: 0, vy: 0 },
      bottom: { x: 210, y: 620, vx: 0, vy: 0, playerId: bottomPlayer.id },
      top: { x: 210, y: 100, vx: 0, vy: 0, playerId: topPlayer.id },
      score: { bottom: 0, top: 0 },
      updatedAt: Date.now(),
      winnerId: null,
      finished: false
    };
  }

  function startLocalMatch(mode) {
    cleanupRealtime();
    showScreen('game');
    startGame(mode, { playerSide: 'bottom', isHost: true });
  }

  function startGame(mode, options = {}) {
    game.mode = mode;
    game.running = true;
    game.isHost = options.isHost !== false;
    game.playerSide = options.playerSide || 'bottom';
    game.practiceBoost = mode === 'training' ? 1.23 : 1.08;
    const skin = selectedSkin();
    const enemySkin = skins.find(s => s.id === (options.opponent?.skinId || 'misty')) || skins[2];
    game.player = { x: 210, y: game.playerSide === 'bottom' ? 620 : 100, r: 30, colorA: skin.colorA, colorB: skin.colorB, emoji: skin.emoji, vx: 0, vy: 0 };
    game.enemy = { x: 210, y: game.playerSide === 'bottom' ? 100 : 620, r: 30, colorA: enemySkin.colorA, colorB: enemySkin.colorB, emoji: enemySkin.emoji, vx: 0, vy: 0 };
    game.remoteMallet = { x: game.enemy.x, y: game.enemy.y, vx: 0, vy: 0 };
    game.playerPrev = { x: game.player.x, y: game.player.y };
    game.puck = { x: 210, y: 360, r: 16, vx: 0, vy: 0 };
    game.score = { left: 0, right: 0 };
    game.lastTs = 0;

    els.gameModeTitle.textContent = mode === 'online' ? '1 на 1 онлайн' : mode === 'training' ? 'Тренировка скорости' : 'Матч против ИИ';
    els.gameSubtitle.textContent = mode === 'training' ? 'ускоренная физика шайбы' : 'до 5 голов';
    els.leftName.textContent = game.playerSide === 'bottom' ? profile.name : (options.opponent?.name || 'Соперник');
    els.rightName.textContent = game.playerSide === 'bottom' ? (options.opponent?.name || (mode === 'bot' ? 'Bot Nova' : 'Bot')) : profile.name;
    els.leftElo.textContent = `ELO ${game.playerSide === 'bottom' ? Math.round(profile.elo) : (options.opponent?.elo || 1000)}`;
    const rightEloValue = game.playerSide === 'bottom' ? (options.opponent?.elo ?? (mode === 'bot' ? 1020 : 1000)) : Math.round(profile.elo);
    els.rightElo.textContent = `ELO ${rightEloValue}`;
    els.leftAvatar.textContent = game.playerSide === 'bottom' ? skin.emoji : enemySkin.emoji;
    els.rightAvatar.textContent = game.playerSide === 'bottom' ? enemySkin.emoji : skin.emoji;
    updateScoreUi();
    hideOverlay();
    stopGameLoop();
    game.loopId = requestAnimationFrame(loop);
  }

  function loop(ts) {
    if (!game.running) return;
    if (!game.lastTs) game.lastTs = ts;
    const dt = Math.min(0.02, (ts - game.lastTs) / 1000);
    game.lastTs = ts;

    if (game.mode === 'bot' || game.mode === 'training') updateBot(dt);
    if (game.mode === 'online') updateOnlineFrame(dt);
    if (game.mode !== 'online' || game.isHost) updatePuck(dt);
    render();
    game.loopId = requestAnimationFrame(loop);
  }

  function updateBot(dt) {
    const targetX = game.puck.x + clamp(game.puck.vx * 0.04, -40, 40);
    const targetY = 150 + clamp((game.puck.y - 140) * 0.35, -20, 100);
    game.enemy.x += (targetX - game.enemy.x) * Math.min(1, dt * 5.6);
    game.enemy.y += (targetY - game.enemy.y) * Math.min(1, dt * 5.6);
    clampMallet(game.enemy, 'top');
    hitPuckFrom(game.enemy, dt);
  }

  function updateOnlineFrame() {
    hitPuckFrom(game.player, 0.016);
    if (!game.isHost && currentMatch?.state) {
      const st = currentMatch.state;
      const hostPuck = st.puck;
      game.puck.x += (hostPuck.x - game.puck.x) * 0.35;
      game.puck.y += (hostPuck.y - game.puck.y) * 0.35;
      game.puck.vx = hostPuck.vx;
      game.puck.vy = hostPuck.vy;
      const enemySource = game.playerSide === 'bottom' ? st.top : st.bottom;
      game.enemy.x += (enemySource.x - game.enemy.x) * 0.45;
      game.enemy.y += (enemySource.y - game.enemy.y) * 0.45;
      syncScoreFromState(st.score);
      if (st.finished && !els.overlayMessage.textContent) finishMatchFromRemote(st);
    }
    if (game.isHost) {
      hitPuckFrom(game.enemy, 0.016);
    }
  }

  function updatePuck(dt) {
    game.puck.x += game.puck.vx * dt;
    game.puck.y += game.puck.vy * dt;
    game.puck.vx *= 0.994;
    game.puck.vy *= 0.994;

    if (Math.abs(game.puck.vx) + Math.abs(game.puck.vy) < 5) {
      game.puck.vx *= 0.98;
      game.puck.vy *= 0.98;
    }

    if (game.puck.x < game.puck.r || game.puck.x > 420 - game.puck.r) {
      game.puck.x = clamp(game.puck.x, game.puck.r, 420 - game.puck.r);
      game.puck.vx *= -0.98;
      playSound('wall');
    }

    const goalWidth = 118;
    const goalLeft = (420 - goalWidth) / 2;
    const goalRight = goalLeft + goalWidth;
    const inGoalX = game.puck.x > goalLeft && game.puck.x < goalRight;

    if (game.puck.y < game.puck.r) {
      if (inGoalX) scoreGoal('bottom');
      else {
        game.puck.y = game.puck.r;
        game.puck.vy *= -1;
      }
    }
    if (game.puck.y > 720 - game.puck.r) {
      if (inGoalX) scoreGoal('top');
      else {
        game.puck.y = 720 - game.puck.r;
        game.puck.vy *= -1;
      }
    }

    hitPuckFrom(game.player, dt);
  }

  function hitPuckFrom(mallet, dt) {
    const dx = game.puck.x - mallet.x;
    const dy = game.puck.y - mallet.y;
    const dist = Math.hypot(dx, dy);
    const minDist = game.puck.r + mallet.r;
    if (dist < minDist) {
      const nx = dx / (dist || 1);
      const ny = dy / (dist || 1);
      const overlap = minDist - dist;
      game.puck.x += nx * overlap;
      game.puck.y += ny * overlap;

      const impulseX = (mallet.vx * 1.55 + nx * 620) * game.practiceBoost;
      const impulseY = (mallet.vy * 1.55 + ny * 620) * game.practiceBoost;
      game.puck.vx = clamp(game.puck.vx + impulseX * dt * 18, -1050, 1050);
      game.puck.vy = clamp(game.puck.vy + impulseY * dt * 18, -1300, 1300);
      playSound('hit');
      if (profile.vibrationEnabled && navigator.vibrate) navigator.vibrate(8);
    }
  }

  function clampMallet(mallet, side) {
    mallet.x = clamp(mallet.x, mallet.r, 420 - mallet.r);
    if (side === 'bottom') mallet.y = clamp(mallet.y, 390, 720 - mallet.r);
    else mallet.y = clamp(mallet.y, mallet.r, 330);
  }

  function scoreGoal(scoringSide) {
    if (!game.running) return;
    if (scoringSide === game.playerSide) game.score.left += 1; else game.score.right += 1;
    if (game.mode === 'online') {
      if (game.playerSide === 'top') {
        const tmp = game.score.left; game.score.left = game.score.right; game.score.right = tmp;
      }
    }
    updateScoreUi();
    playSound('goal');
    if (game.score.left >= targetScore || game.score.right >= targetScore) {
      endMatch(game.score.left > game.score.right ? 'win' : 'lose');
    } else {
      resetPuck();
    }
  }

  function resetPuck() {
    game.puck.x = 210;
    game.puck.y = 360;
    game.puck.vx = (Math.random() - 0.5) * 220;
    game.puck.vy = (Math.random() > 0.5 ? 1 : -1) * 260;
  }

  function updateScoreUi() {
    els.leftScore.textContent = game.score.left;
    els.rightScore.textContent = game.score.right;
  }

  function syncScoreFromState(score) {
    const mapped = game.playerSide === 'bottom'
      ? { left: score.bottom, right: score.top }
      : { left: score.top, right: score.bottom };
    if (mapped.left !== game.score.left || mapped.right !== game.score.right) {
      game.score = mapped;
      updateScoreUi();
    }
  }

  async function endMatch(result) {
    game.running = false;
    showOverlay(result === 'win' ? 'Победа!' : result === 'lose' ? 'Поражение' : 'Ничья');
    if (game.mode === 'online' && currentMatch) {
      const st = currentMatch.state || {};
      const hostWinnerId = result === 'win' ? profile.id : getOpponentId();
      try {
        await supabase.from('matches').update({
          status: 'finished',
          winner_id: result === 'draw' ? null : hostWinnerId,
          state: { ...st, finished: true, winnerId: result === 'draw' ? null : hostWinnerId, score: normalizedOnlineScore(), updatedAt: Date.now() }
        }).eq('id', currentMatch.id);
      } catch (e) {
        console.warn(e);
      }
      await applyRatingChange(result, currentMatch);
    } else {
      const pseudoMatch = {
        player_one_elo: profile.elo,
        player_two_elo: game.mode === 'bot' ? 1020 : 980
      };
      await applyRatingChange(result, pseudoMatch, game.mode !== 'training');
    }
    setTimeout(() => {
      if (game.mode !== 'online') showScreen('home');
    }, 1400);
  }

  function normalizedOnlineScore() {
    return game.playerSide === 'bottom'
      ? { bottom: game.score.left, top: game.score.right }
      : { bottom: game.score.right, top: game.score.left };
  }

  function getOpponentId() {
    if (!currentMatch) return null;
    return currentMatch.player_one_id === profile.id ? currentMatch.player_two_id : currentMatch.player_one_id;
  }

  async function applyRatingChange(result, matchRow, affectElo = true) {
    let delta = 0;
    if (affectElo) {
      const selfElo = currentMatch ? (currentMatch.player_one_id === profile.id ? matchRow.player_one_elo : matchRow.player_two_elo) : profile.elo;
      const oppElo = currentMatch ? (currentMatch.player_one_id === profile.id ? matchRow.player_two_elo : matchRow.player_one_elo) : matchRow.player_two_elo;
      delta = calculateEloDelta(selfElo, oppElo, result);
      profile.elo = Math.max(100, Math.round(profile.elo + delta));
    }
    if (result === 'win') { profile.wins += 1; profile.coins += 35; }
    else if (result === 'lose') { profile.losses += 1; profile.coins += 10; }
    else { profile.draws += 1; profile.coins += 20; }
    profile.lastResult = `${result === 'win' ? 'победа' : result === 'lose' ? 'поражение' : 'ничья'} • ${affectElo ? (delta >= 0 ? '+' : '') + delta + ' ELO' : 'без ELO'}`;
    saveProfile();
    await upsertProfile();
    loadLeaderboard();
  }

  function calculateEloDelta(myElo, oppElo, result) {
    const score = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
    const expected = 1 / (1 + Math.pow(10, (oppElo - myElo) / 400));
    const streakBoost = Math.min(1.2, 1 + Math.max(0, profile.wins - profile.losses) * 0.02);
    const k = myElo < 1200 ? 36 : myElo < 1800 ? 28 : 22;
    return Math.round((k * streakBoost) * (score - expected));
  }

  function applyRemoteMatchState(row) {
    if (!row?.state) return;
    if (!game.running) return;
    currentMatch = row;
    const st = row.state;
    syncScoreFromState(st.score);
    const enemySource = game.playerSide === 'bottom' ? st.top : st.bottom;
    game.enemy.x = enemySource.x;
    game.enemy.y = enemySource.y;
    if (game.playerSide === 'bottom') {
      game.puck.x = st.puck.x;
      game.puck.y = st.puck.y;
    } else {
      game.puck.x = 420 - st.puck.x;
      game.puck.y = 720 - st.puck.y;
    }
    if (st.finished) finishMatchFromRemote(st);
  }

  function finishMatchFromRemote(st) {
    if (!game.running) return;
    game.running = false;
    const win = st.winnerId === profile.id;
    showOverlay(st.winnerId ? (win ? 'Победа!' : 'Поражение') : 'Ничья');
  }

  async function pushOnlineState() {
    if (!currentMatch || !game.running) return;
    const base = currentMatch.state || defaultMatchState(profile, { id: getOpponentId() });
    let nextState = structuredClone(base);
    if (game.playerSide === 'bottom') {
      nextState.bottom = { x: game.player.x, y: game.player.y, vx: game.player.vx, vy: game.player.vy, playerId: profile.id };
    } else {
      nextState.top = { x: game.player.x, y: game.player.y, vx: game.player.vx, vy: game.player.vy, playerId: profile.id };
    }
    if (game.isHost) {
      nextState.puck = { x: game.puck.x, y: game.puck.y, vx: game.puck.vx, vy: game.puck.vy };
      nextState.score = normalizedOnlineScore();
    }
    nextState.updatedAt = Date.now();
    try {
      const { error } = await supabase.from('matches').update({ state: nextState }).eq('id', currentMatch.id);
      if (error) throw error;
    } catch (e) {
      console.warn('state push failed', e);
    }
  }

  function setupTouchControls() {
    const pointer = { active: false };
    const update = e => {
      if (!pointer.active || !game.running) return;
      const rect = els.canvas.getBoundingClientRect();
      const touch = e.touches ? e.touches[0] : e;
      const x = ((touch.clientX - rect.left) / rect.width) * 420;
      const y = ((touch.clientY - rect.top) / rect.height) * 720;
      game.player.vx = (x - game.playerPrev.x) * 7.4;
      game.player.vy = (y - game.playerPrev.y) * 7.4;
      game.player.x = x;
      game.player.y = y;
      clampMallet(game.player, game.playerSide);
      game.playerPrev.x = game.player.x;
      game.playerPrev.y = game.player.y;
    };

    els.canvas.addEventListener('touchstart', e => { pointer.active = true; initSound(); update(e); }, { passive: true });
    els.canvas.addEventListener('touchmove', update, { passive: true });
    els.canvas.addEventListener('touchend', () => { pointer.active = false; game.player.vx = 0; game.player.vy = 0; });
    els.canvas.addEventListener('mousedown', e => { pointer.active = true; initSound(); update(e); });
    window.addEventListener('mousemove', update);
    window.addEventListener('mouseup', () => { pointer.active = false; game.player.vx = 0; game.player.vy = 0; });
  }

  function render() {
    ctx.clearRect(0, 0, 420, 720);
    drawRink();
    drawGoal(151, 0);
    drawGoal(151, 704);
    drawCenter();
    drawMallet(game.enemy);
    drawMallet(game.player);
    drawPuck();
  }

  function drawRink() {
    const grad = ctx.createLinearGradient(0, 0, 0, 720);
    grad.addColorStop(0, '#effbff');
    grad.addColorStop(1, '#d9f5ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 420, 720);
    ctx.strokeStyle = 'rgba(83,161,200,0.34)';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 404, 704);
    ctx.strokeStyle = 'rgba(255,90,90,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 360); ctx.lineTo(420, 360); ctx.stroke();
    [140, 280, 580, 440].forEach((y, i) => {
      const x = i % 2 === 0 ? 110 : 310;
      ctx.beginPath(); ctx.arc(x, y, 52, 0, Math.PI * 2); ctx.stroke();
    });
  }

  function drawCenter() {
    ctx.strokeStyle = 'rgba(90,140,220,0.4)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(210, 360, 60, 0, Math.PI * 2); ctx.stroke();
  }

  function drawGoal(x, y) {
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillRect(x, y, 118, 16);
    ctx.strokeStyle = 'rgba(88,146,190,0.55)';
    ctx.strokeRect(x, y, 118, 16);
  }

  function drawMallet(mallet) {
    const grad = ctx.createLinearGradient(mallet.x - mallet.r, mallet.y - mallet.r, mallet.x + mallet.r, mallet.y + mallet.r);
    grad.addColorStop(0, mallet.colorA);
    grad.addColorStop(1, mallet.colorB);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(mallet.x, mallet.y, mallet.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '28px Nunito';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mallet.emoji, mallet.x, mallet.y + 1);
  }

  function drawPuck() {
    const shadow = ctx.createRadialGradient(game.puck.x - 4, game.puck.y - 6, 2, game.puck.x, game.puck.y, 18);
    shadow.addColorStop(0, '#2d2d2d');
    shadow.addColorStop(1, '#080808');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.arc(game.puck.x, game.puck.y, game.puck.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.stroke();
    if (Math.hypot(game.puck.vx, game.puck.vy) > 200) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(game.puck.x, game.puck.y);
      ctx.lineTo(game.puck.x - game.puck.vx * 0.02, game.puck.y - game.puck.vy * 0.02);
      ctx.stroke();
    }
  }

  function stopGameLoop() {
    if (game.loopId) cancelAnimationFrame(game.loopId);
    game.loopId = null;
    game.running = false;
  }

  function showOverlay(text) {
    els.overlayMessage.textContent = text;
    els.overlayMessage.classList.remove('hidden');
  }

  function hideOverlay() {
    els.overlayMessage.textContent = '';
    els.overlayMessage.classList.add('hidden');
  }

  function cleanupRealtime() {
    cancelMatchmaking();
    if (channel) { supabase.removeChannel(channel); channel = null; }
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
    currentMatch = null;
  }

  function toast(text) {
    showOverlay(text);
    setTimeout(hideOverlay, 900);
  }

  function initSound() {
    if (!profile.soundEnabled || soundCtx) return;
    soundCtx = new (window.AudioContext || window.webkitAudioContext)();
  }

  function playSound(type) {
    if (!profile.soundEnabled || !soundCtx) return;
    const osc = soundCtx.createOscillator();
    const gain = soundCtx.createGain();
    osc.connect(gain); gain.connect(soundCtx.destination);
    const now = soundCtx.currentTime;
    const map = {
      hit: [420, 0.03, 'square'],
      wall: [250, 0.02, 'triangle'],
      goal: [660, 0.14, 'sine']
    };
    const [freq, dur, wave] = map[type] || [300, 0.04, 'sine'];
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function hexToRgba(hex, alpha) {
    const n = hex.replace('#', '');
    const int = parseInt(n.length === 3 ? n.split('').map(c => c + c).join('') : n, 16);
    const r = (int >> 16) & 255, g = (int >> 8) & 255, b = int & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
  }
})();

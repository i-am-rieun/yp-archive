/* 연애 예측 이벤트: 시즌별 전체 조합을 제공하고 저장 후 참여 집계를 공개합니다. */
(() => {
  'use strict';
  const db = window.supabaseClient;
  const $ = (id) => document.getElementById(id);
  const cards = $('predictionEventCards');
  const dialog = $('predictionEventDialog');
  if (!cards || !dialog || !db) return;

  const participantStorageKey = 'yp_archive_prediction_participant';
  let activeEvent = null;
  let activePairs = [];
  let participantKey = '';

  function getParticipantKey() {
    try {
      let key = localStorage.getItem(participantStorageKey);
      if (!key) {
        key = crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
        localStorage.setItem(participantStorageKey, key);
      }
      return key;
    } catch (_) { return ''; }
  }

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateText = (value) => value ? new Date(value).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '마감일 미정';
  const isOpen = (event) => event.status === 'open' && (!event.closes_at || new Date(event.closes_at).getTime() > Date.now());

  function pairOptions(males, females) {
    return females.flatMap(female => males.map(male => ({ male, female, key: `${male.id}:${female.id}` })))
      .sort((a, b) => `${a.male.name} ${a.female.name}`.localeCompare(`${b.male.name} ${b.female.name}`, 'ko-KR'));
  }

  async function fetchStats(eventKey, status) {
    const [{ data: stats, error: statsError }, { data: result, error: resultError }] = await Promise.all([
      db.rpc('get_event_prediction_stats', { p_event_key: eventKey }),
      db.rpc('get_event_prediction_result', { p_event_key: eventKey })
    ]);
    if (statsError) throw statsError;
    if (resultError) throw resultError;
    return { stats: stats || { total: 0, pairs: [] }, result: status === 'revealed' ? (result || {}) : {} };
  }

  function statsMarkup(stats, result, castMap) {
    const top = (stats.pairs || []).slice(0, 5);
    const rows = top.map((pair, index) => {
      const male = castMap[String(pair.male_cast_id)]?.name || '출연자 정보 없음';
      const female = castMap[String(pair.female_cast_id)]?.name || '출연자 정보 없음';
      return `<li><span>${index + 1}. ${esc(male)} ♥ ${esc(female)}</span><strong>${Number(pair.votes || 0).toLocaleString('ko-KR')}표</strong></li>`;
    }).join('');
    const official = result?.male_cast_id && result?.female_cast_id
      ? `<p class="prediction-official-result">방송 최종 커플: ${esc(castMap[String(result.male_cast_id)]?.name || '출연자')} ♥ ${esc(castMap[String(result.female_cast_id)]?.name || '출연자')}</p>` : '';
    return `<div class="prediction-stats-heading"><strong>참여자 ${Number(stats.total || 0).toLocaleString('ko-KR')}명</strong><span>상위 예측 조합</span></div>${rows ? `<ol>${rows}</ol>` : '<p class="prediction-stats-empty">아직 저장된 예측이 없습니다.</p>'}${official}`;
  }

  function renderEvents(events, castsBySeason, statsByEvent, castMap) {
    const activeEvents = events.filter(isOpen);
    const section = cards.closest('.prediction-section');
    if (section) section.hidden = !activeEvents.length;
    if (!activeEvents.length) {
      cards.innerHTML = '';
      return;
    }
    cards.innerHTML = activeEvents.map(event => {
      const roster = castsBySeason[event.season_id] || [];
      const males = roster.filter(person => person.gender === 'male');
      const females = roster.filter(person => person.gender === 'female');
      const count = males.length * females.length;
      const open = isOpen(event) && count > 0;
      const status = event.status === 'revealed' ? '결과 공개' : open ? '참여 가능' : '참여 마감';
      const data = statsByEvent[event.event_key] || { stats: { total: 0, pairs: [] }, result: {} };
      const compact = statsMarkup(data.stats, data.result, castMap);
      return `<article class="prediction-event-card"><div class="prediction-event-meta"><span class="prediction-event-status ${open ? '' : 'is-closed'}">${status}</span><span>커플 조합 ${count.toLocaleString('ko-KR')}개</span></div><h3>${esc(event.title)}</h3><p>${esc(event.description || '')}</p><div class="prediction-event-meta"><span>마감 ${esc(dateText(event.closes_at))}</span><span>남 ${males.length}명 · 여 ${females.length}명</span></div><div class="prediction-event-card-stats">${compact}</div><button type="button" class="prediction-event-action" data-prediction-event="${esc(event.event_key)}" ${count ? '' : 'disabled'}>${open ? '커플 예측 선택하기' : '예측 결과 확인하기'}</button></article>`;
    }).join('');
  }

  async function loadEvents() {
    try {
      const { data: events, error } = await db.from('prediction_events')
        .select('event_key,title,description,season_id,status,closes_at,is_published,deleted_at').eq('is_published', true).is('deleted_at', null).order('id');
      if (error) throw error;
      const activeEvents = (events || []).filter(isOpen);
      if (!activeEvents.length) { renderEvents([], {}, {}, {}); return; }
      const seasonIds = [...new Set(activeEvents.map(item => item.season_id))];
      const { data: casts, error: castError } = await db.from('cast_members')
        .select('id,season_id,name,gender,is_published').in('season_id', seasonIds).eq('is_published', true);
      if (castError) throw castError;
      const bySeason = {};
      const castMap = {};
      (casts || []).forEach(person => {
        (bySeason[person.season_id] ||= []).push(person);
        castMap[String(person.id)] = person;
      });
      const statsEntries = await Promise.all(activeEvents.map(async item => [item.event_key, await fetchStats(item.event_key, item.status)]));
      renderEvents(activeEvents, bySeason, Object.fromEntries(statsEntries), castMap);
    } catch (error) {
      console.error('[연애 예측 이벤트]', error);
      const section = cards.closest('.prediction-section');
      if (section) section.hidden = true;
      cards.innerHTML = '';
    }
  }

  async function onCardClick(event) {
    const button = event.target.closest('[data-prediction-event]');
    if (!button) return;
    const key = button.dataset.predictionEvent;
    button.disabled = true;
    try {
      const { data: eventData, error } = await db.from('prediction_events')
        .select('event_key,title,description,season_id,status,closes_at,is_published,deleted_at').eq('event_key', key).eq('is_published', true).is('deleted_at', null).single();
      if (error) throw error;
      if (!isOpen(eventData)) {
        await loadEvents();
        return;
      }
      const canParticipate = true;
      const { data: castData, error: castError } = await db.from('cast_members')
        .select('id,season_id,name,gender').eq('season_id', eventData.season_id).eq('is_published', true);
      if (castError) throw castError;
      const males = (castData || []).filter(person => person.gender === 'male');
      const females = (castData || []).filter(person => person.gender === 'female');
      activePairs = pairOptions(males, females);
      if (!activePairs.length) throw new Error('공개된 남녀 출연자 조합이 없습니다.');
      activeEvent = eventData;
      const castMap = Object.fromEntries((castData || []).map(person => [String(person.id), person]));

      $('predictionDialogTitle').textContent = eventData.title;
      $('predictionDialogDescription').textContent = `${eventData.description || ''} · 마감 ${dateText(eventData.closes_at)}`;
      $('predictionPairCount').textContent = `선택 가능한 전체 조합 ${activePairs.length.toLocaleString('ko-KR')}개 · 가나다순 정렬`;
      $('predictionPairSelect').innerHTML = '<option value="">커플 조합을 선택하세요.</option>' + activePairs.map(pair => `<option value="${pair.key}">${esc(pair.male.name)} ♥ ${esc(pair.female.name)}</option>`).join('');
      $('predictionPairSelect').disabled = !canParticipate;
      $('predictionMyChoice').textContent = '';
      $('predictionDialogStatus').textContent = canParticipate ? '' : '이벤트 참여가 마감되었습니다. 결과를 확인할 수 있습니다.';
      $('predictionSaveButton').hidden = !canParticipate;
      $('predictionSaveButton').disabled = !canParticipate;
      participantKey = getParticipantKey();

      if (participantKey) {
        const { data: saved, error: savedError } = await db.rpc('get_my_event_prediction', {
          p_event_key: key, p_participant_key: participantKey
        });
        if (!savedError && saved?.male_cast_id && saved?.female_cast_id) {
          const savedKey = `${saved.male_cast_id}:${saved.female_cast_id}`;
          if (activePairs.some(pair => pair.key === savedKey)) {
            $('predictionPairSelect').value = savedKey;
            $('predictionMyChoice').textContent = `내 예측: ${castMap[String(saved.male_cast_id)].name} ♥ ${castMap[String(saved.female_cast_id)].name}`;
          }
        }
      }
      if (canParticipate && !participantKey) {
        $('predictionDialogStatus').textContent = '브라우저 저장 기능을 사용할 수 없어 예측 식별 정보를 만들지 못했습니다.';
        $('predictionSaveButton').disabled = true;
      }
      const { stats, result } = await fetchStats(key, eventData.status);
      $('predictionStats').innerHTML = statsMarkup(stats, result, castMap);
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } catch (error) {
      $('predictionDialogStatus').textContent = error.message || '이벤트를 열지 못했습니다.';
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } finally { button.disabled = false; }
  }

  async function savePrediction() {
    const button = $('predictionSaveButton');
    const [maleId, femaleId] = $('predictionPairSelect').value.split(':').map(Number);
    if (!activeEvent || !maleId || !femaleId) {
      $('predictionDialogStatus').textContent = '커플 조합을 선택하세요.';
      return;
    }
    if (!participantKey) {
      $('predictionDialogStatus').textContent = '브라우저 저장 기능을 사용할 수 없습니다.';
      return;
    }
    button.disabled = true;
    $('predictionDialogStatus').textContent = '예측을 저장하고 있습니다.';
    try {
      const { error } = await db.rpc('submit_event_prediction', {
        p_event_key: activeEvent.event_key, p_participant_key: participantKey,
        p_male_cast_id: maleId, p_female_cast_id: femaleId
      });
      if (error) throw error;
      const selected = activePairs.find(pair => pair.key === `${maleId}:${femaleId}`);
      $('predictionMyChoice').textContent = `저장된 예측: ${selected.male.name} ♥ ${selected.female.name}`;
      const castMap = Object.fromEntries(activePairs.flatMap(pair => [[String(pair.male.id), pair.male], [String(pair.female.id), pair.female]]));
      const { stats, result } = await fetchStats(activeEvent.event_key, activeEvent.status);
      $('predictionStats').innerHTML = statsMarkup(stats, result, castMap);
      $('predictionDialogStatus').textContent = '예측을 저장했습니다. 현재 참여자 수와 상위 5개 예측 조합이 반영되었습니다. 마감 전까지 조합을 변경할 수 있습니다.';
      await loadEvents();
    } catch (error) {
      $('predictionDialogStatus').textContent = error.message || '예측 저장에 실패했습니다.';
    } finally { button.disabled = false; }
  }

  cards.addEventListener('click', onCardClick);
  $('predictionSaveButton').addEventListener('click', savePrediction);
  $('predictionCancelButton').addEventListener('click', () => dialog.close());
  participantKey = getParticipantKey();
  loadEvents();
})();

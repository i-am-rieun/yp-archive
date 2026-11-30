/* 연애 예측 이벤트: 공개 출연자 남녀의 전체 조합을 생성하고 선택값만 저장합니다. */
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
  let activeCasts = [];
  let participantKey = '';

  function getParticipantKey() {
    try {
      let key = localStorage.getItem(participantStorageKey);
      if (!key) {
        key = crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
        localStorage.setItem(participantStorageKey, key);
      }
      return key;
    } catch (_) { return ''; }
  }
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateText = (value) => value ? new Date(value).toLocaleDateString('ko-KR', {timeZone:'Asia/Seoul'}) : '마감일 미정';
  function pairOptions(males, females) {
    return females.flatMap(female => males.map(male => ({ male, female, key: `${male.id}:${female.id}` })));
  }
  function isOpen(event) {
    return event.status === 'open' && (!event.closes_at || new Date(event.closes_at).getTime() > Date.now());
  }
  function renderEvents(events, castsBySeason) {
    if (!events.length) { cards.innerHTML = '<p class="section-empty">현재 진행 중인 이벤트가 없습니다.</p>'; return; }
    cards.innerHTML = events.map(event => {
      const roster = castsBySeason[event.season_id] || [];
      const males = roster.filter(person => person.gender === 'male');
      const females = roster.filter(person => person.gender === 'female');
      const count = males.length * females.length;
      const open = isOpen(event) && count > 0;
      const status = open ? '참여 가능' : event.status === 'revealed' ? '결과 공개' : '참여 마감';
      return `<article class="prediction-event-card"><div class="prediction-event-meta"><span class="prediction-event-status ${open ? '' : 'is-closed'}">${status}</span><span>커플 조합 ${count.toLocaleString('ko-KR')}개</span></div><h3>${esc(event.title)}</h3><p>${esc(event.description || '')}</p><div class="prediction-event-meta"><span>마감 ${esc(dateText(event.closes_at))}</span><span>남 ${males.length}명 · 여 ${females.length}명</span></div><button type="button" class="prediction-event-action" data-prediction-event="${esc(event.event_key)}" ${open ? '' : 'disabled'}>${open ? '커플 예측 선택하기' : status}</button></article>`;
    }).join('');
  }
  async function loadEvents() {
    try {
      const { data: events, error } = await db.from('prediction_events').select('event_key,title,description,season_id,status,closes_at').order('id');
      if (error) throw error;
      const seasonIds = [...new Set((events || []).map(item => item.season_id))];
      const { data: casts, error: castError } = await db.from('cast_members').select('id,season_id,name,gender,is_published').in('season_id', seasonIds).eq('is_published', true).order('name');
      if (castError) throw castError;
      const bySeason = {};
      (casts || []).forEach(person => { (bySeason[person.season_id] ||= []).push(person); });
      renderEvents(events || [], bySeason);
      cards.addEventListener('click', onCardClick);
    } catch (error) {
      console.error('[연애 예측 이벤트]', error);
      cards.innerHTML = '<p class="section-empty">이벤트 정보를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.</p>';
    }
  }
  async function onCardClick(event) {
    const button = event.target.closest('[data-prediction-event]');
    if (!button) return;
    const key = button.dataset.predictionEvent;
    button.disabled = true;
    try {
      const { data: eventData, error } = await db.from('prediction_events').select('event_key,title,description,season_id,status,closes_at').eq('event_key', key).single();
      if (error) throw error;
      if (!isOpen(eventData)) throw new Error('이 이벤트는 참여가 마감되었습니다.');
      const { data: castData, error: castError } = await db.from('cast_members').select('id,season_id,name,gender').eq('season_id', eventData.season_id).eq('is_published', true).order('name');
      if (castError) throw castError;
      activeCasts = castData || [];
      const males = activeCasts.filter(person => person.gender === 'male');
      const females = activeCasts.filter(person => person.gender === 'female');
      activePairs = pairOptions(males, females);
      if (!activePairs.length) throw new Error('공개된 남녀 출연자 조합이 없습니다.');
      activeEvent = eventData;
      $('predictionDialogTitle').textContent = eventData.title;
      $('predictionDialogDescription').textContent = `${eventData.description || ''} · 마감 ${dateText(eventData.closes_at)}`;
      $('predictionPairCount').textContent = `선택 가능한 전체 조합 ${activePairs.length.toLocaleString('ko-KR')}개`;
      $('predictionPairSelect').innerHTML = '<option value="">커플 조합을 선택하세요.</option>' + activePairs.map(pair => `<option value="${pair.key}">${esc(pair.male.name)} ♥ ${esc(pair.female.name)}</option>`).join('');
      $('predictionMyChoice').textContent = '';
      $('predictionDialogStatus').textContent = '';
      $('predictionSaveButton').disabled = false;
      participantKey = getParticipantKey();
      if (participantKey) {
        const { data: saved, error: savedError } = await db.rpc('get_my_event_prediction', { p_event_key: key, p_participant_key: participantKey });
        if (!savedError && saved?.male_cast_id && saved?.female_cast_id) {
          const savedKey = `${saved.male_cast_id}:${saved.female_cast_id}`;
          if (activePairs.some(pair => pair.key === savedKey)) {
            $('predictionPairSelect').value = savedKey;
            $('predictionMyChoice').textContent = '기존 예측이 있습니다. 조합을 변경한 뒤 다시 저장할 수 있습니다.';
          }
        }
      }
      if (!participantKey) $('predictionDialogStatus').textContent = '브라우저 저장 기능을 사용할 수 없어 예측 식별 정보를 만들지 못했습니다.';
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
    if (!activeEvent || !maleId || !femaleId) { $('predictionDialogStatus').textContent = '커플 조합을 선택하세요.'; return; }
    if (!participantKey) { $('predictionDialogStatus').textContent = '브라우저 저장 기능을 사용할 수 없습니다.'; return; }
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
      $('predictionDialogStatus').textContent = '예측을 저장했습니다. 마감 전까지 조합을 변경할 수 있습니다.';
    } catch (error) {
      $('predictionDialogStatus').textContent = error.message || '예측 저장에 실패했습니다.';
    } finally { button.disabled = false; }
  }
  $('predictionSaveButton').addEventListener('click', savePrediction);
  $('predictionCancelButton').addEventListener('click', () => dialog.close());
  loadEvents();
})();

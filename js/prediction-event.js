/* 연프도감 참여형 연애 예측 이벤트 */
(() => {
  "use strict";

  const db = window.supabaseClient;
  const eventGrid = document.getElementById("predictionEventGrid");
  const dialog = document.getElementById("predictionDialog");
  if (!eventGrid || !dialog) return;
  if (!db || typeof db.rpc !== "function") {
    eventGrid.innerHTML = '<p class="prediction-empty">이벤트 연결을 초기화하지 못했습니다. 잠시 후 다시 접속해 주세요.</p>';
    return;
  }

  const EVENT_KEYS = ["solo-34", "sagye-17", "n-2"];
  const PROGRAM_LABELS = {
    "solo-34": "나는 SOLO · 34기",
    "sagye-17": "나솔사계 · 글로벌 특집",
    "n-2": "돌싱앤모솔 · 2기"
  };
  const state = { events: [], cast: [], activeEvent: null, myPrediction: null, stats: null };
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const isOpen = event => event.status === "open" && (!event.closes_at || new Date(event.closes_at).getTime() > Date.now());

  function participantKey() {
    const key = "yp_archive_prediction_participant";
    try {
      let value = localStorage.getItem(key);
      if (!value) {
        value = window.crypto?.randomUUID
          ? window.crypto.randomUUID()
          : Array.from(window.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
        localStorage.setItem(key, value);
      }
      return value;
    } catch (_) {
      if (!window.__ypPredictionParticipant) {
        window.__ypPredictionParticipant = window.crypto?.randomUUID
          ? window.crypto.randomUUID()
          : `participant-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      return window.__ypPredictionParticipant;
    }
  }

  function dateLabel(value) {
    if (!value) return "마감일 미정";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "마감일 미정" : `마감 ${date.toLocaleString("ko-KR", { month:"long", day:"numeric", hour:"2-digit", minute:"2-digit" })}`;
  }

  function castName(id) {
    return state.cast.find(item => String(item.id) === String(id))?.name || "출연자";
  }

  async function loadEvents() {
    eventGrid.innerHTML = '<p class="prediction-loading">이벤트 정보를 불러오는 중입니다.</p>';
    const { data: events, error } = await db.from("prediction_events")
      .select("id,event_key,title,description,season_id,status,closes_at")
      .in("event_key", EVENT_KEYS);
    if (error) throw error;
    state.events = (events || []).sort((a,b) => EVENT_KEYS.indexOf(a.event_key) - EVENT_KEYS.indexOf(b.event_key));
    if (!state.events.length) {
      eventGrid.innerHTML = '<p class="prediction-empty">현재 참여할 수 있는 이벤트가 없습니다.</p>';
      return;
    }
    const seasonIds = [...new Set(state.events.map(item => item.season_id))];
    const { data: cast, error: castError } = await db.from("cast_members")
      .select("id,name,gender,season_id")
      .in("season_id", seasonIds)
      .eq("is_published", true)
      .order("id", { ascending: true });
    if (castError) throw castError;
    state.cast = cast || [];
    await refreshCards();
  }

  async function getStats(eventKey) {
    const { data, error } = await db.rpc("get_event_prediction_stats", { p_event_key: eventKey });
    if (error) throw error;
    return data || { total: 0, pairs: [] };
  }

  async function refreshCards() {
    const stats = await Promise.all(state.events.map(event => getStats(event.event_key)));
    eventGrid.innerHTML = state.events.map((event, index) => {
      const open = isOpen(event);
      const total = Number(stats[index]?.total || 0);
      return `<article class="prediction-event-card">
        <div class="prediction-event-card-top"><span class="prediction-program-name">${esc(PROGRAM_LABELS[event.event_key] || event.title)}</span><span class="prediction-status ${open ? "is-open" : ""}">${open ? "참여 가능" : event.status === "revealed" ? "결과 공개" : "예측 마감"}</span></div>
        <h3>${esc(event.title)}</h3><p>${esc(event.description || "출연자 중 최종 커플을 예측해 보세요.")}</p>
        <div class="prediction-event-meta">${esc(dateLabel(event.closes_at))}</div>
        <div class="prediction-event-actions"><span class="prediction-event-count">참여 ${total.toLocaleString("ko-KR")}건</span><button class="prediction-open-button" type="button" data-open-prediction="${esc(event.event_key)}">${open ? "예측 참여하기" : "예측 현황 보기"}</button></div>
      </article>`;
    }).join("");
  }

  function fillCastSelects(event) {
    const members = state.cast.filter(item => String(item.season_id) === String(event.season_id));
    const males = members.filter(item => item.gender === "male");
    const females = members.filter(item => item.gender === "female");
    $("predictionMale").innerHTML = '<option value="">남성 출연자 선택</option>' + males.map(item => `<option value="${item.id}">${esc(item.name)}</option>`).join("");
    $("predictionFemale").innerHTML = '<option value="">여성 출연자 선택</option>' + females.map(item => `<option value="${item.id}">${esc(item.name)}</option>`).join("");
  }

  async function openEvent(eventKey) {
    const event = state.events.find(item => item.event_key === eventKey);
    if (!event) return;
    state.activeEvent = event;
    state.myPrediction = null;
    state.stats = null;
    $("predictionDialogTitle").textContent = event.title;
    $("predictionDialogDescription").textContent = event.description || "";
    $("predictionFeedback").textContent = "";
    $("predictionFeedback").className = "prediction-feedback";
    $("predictionDeadline").textContent = dateLabel(event.closes_at);
    fillCastSelects(event);
    const open = isOpen(event);
    $("predictionMale").disabled = !open;
    $("predictionFemale").disabled = !open;
    $("predictionSubmit").hidden = !open;
    $("predictionForm").hidden = !open;
    $("predictionStatsList").innerHTML = '<p class="prediction-loading">예측 현황을 불러오는 중입니다.</p>';
    $("predictionTotal").textContent = "집계 중";
    $("predictionResult").hidden = true;
    dialog.showModal();

    try {
      const key = participantKey();
      const [mine, stats, result] = await Promise.all([
        db.rpc("get_my_event_prediction", { p_event_key: eventKey, p_participant_key: key }),
        getStats(eventKey),
        db.rpc("get_event_prediction_result", { p_event_key: eventKey })
      ]);
      if (mine.error) throw mine.error;
      if (result.error) throw result.error;
      state.myPrediction = mine.data || {};
      state.stats = stats;
      if (state.myPrediction.male_cast_id) $("predictionMale").value = String(state.myPrediction.male_cast_id);
      if (state.myPrediction.female_cast_id) $("predictionFemale").value = String(state.myPrediction.female_cast_id);
      if (state.myPrediction.male_cast_id) $("predictionFeedback").textContent = "저장된 예측이 있습니다. 참여 마감 전까지 수정할 수 있습니다.";
      renderStats(stats);
      renderResult(event, result.data || {});
    } catch (error) {
      $("predictionStatsList").innerHTML = `<p class="prediction-empty">${esc(error.message || "예측 현황을 불러오지 못했습니다.")}</p>`;
    }
  }

  function renderStats(stats) {
    const total = Number(stats.total || 0);
    $("predictionTotal").textContent = `${total.toLocaleString("ko-KR")}명 참여`;
    const pairs = Array.isArray(stats.pairs) ? stats.pairs : [];
    if (!pairs.length) {
      $("predictionStatsList").innerHTML = '<p class="prediction-empty">첫 번째 예측을 등록해 보세요.</p>';
      return;
    }
    $("predictionStatsList").innerHTML = pairs.slice(0, 6).map(pair => {
      const votes = Number(pair.votes || 0);
      const percent = total ? Math.round(votes / total * 100) : 0;
      return `<div class="prediction-stat-row"><span class="prediction-stat-pair">${esc(castName(pair.male_cast_id))} ♥ ${esc(castName(pair.female_cast_id))}</span><span class="prediction-stat-votes">${votes}표 · ${percent}%</span><span class="prediction-stat-track"><i style="width:${percent}%"></i></span></div>`;
    }).join("");
  }

  function renderResult(event, result) {
    const box = $("predictionResult");
    if (event.status !== "revealed" || !result.male_cast_id || !result.female_cast_id) return;
    const correct = state.myPrediction &&
      String(state.myPrediction.male_cast_id) === String(result.male_cast_id) &&
      String(state.myPrediction.female_cast_id) === String(result.female_cast_id);
    box.hidden = false;
    box.innerHTML = `<strong>공식 결과</strong><br>${esc(castName(result.male_cast_id))} ♥ ${esc(castName(result.female_cast_id))}<br>${state.myPrediction?.male_cast_id ? (correct ? "내 예측이 정답입니다." : "이번 예측은 정답과 다릅니다.") : "등록된 내 예측이 없습니다."}`;
  }

  async function savePrediction() {
    const event = state.activeEvent;
    if (!event || !isOpen(event)) return;
    const maleId = Number($("predictionMale").value);
    const femaleId = Number($("predictionFemale").value);
    const feedback = $("predictionFeedback");
    const button = $("predictionSubmit");
    if (!maleId || !femaleId) {
      feedback.textContent = "남성과 여성 출연자를 각각 선택해 주세요.";
      feedback.className = "prediction-feedback is-error";
      return;
    }
    button.disabled = true;
    button.textContent = "저장 중";
    feedback.textContent = "";
    try {
      const { error } = await db.rpc("submit_event_prediction", {
        p_event_key: event.event_key,
        p_participant_key: participantKey(),
        p_male_cast_id: maleId,
        p_female_cast_id: femaleId
      });
      if (error) throw error;
      feedback.textContent = "예측을 저장했습니다. 마감 전까지 수정할 수 있습니다.";
      feedback.className = "prediction-feedback is-success";
      state.myPrediction = { male_cast_id: maleId, female_cast_id: femaleId };
      state.stats = await getStats(event.event_key);
      renderStats(state.stats);
      await refreshCards();
    } catch (error) {
      feedback.textContent = error.message || "저장에 실패했습니다.";
      feedback.className = "prediction-feedback is-error";
    } finally {
      button.disabled = false;
      button.textContent = "예측 저장";
    }
  }

  eventGrid.addEventListener("click", event => {
    const button = event.target.closest("[data-open-prediction]");
    if (button) openEvent(button.dataset.openPrediction);
  });
  $("predictionDialogClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  $("predictionSubmit").addEventListener("click", savePrediction);

  loadEvents().catch(error => {
    console.error("[연애 예측 이벤트]", error);
    eventGrid.innerHTML = `<p class="prediction-empty">이벤트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>`;
  });
})();

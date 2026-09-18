"use client";

import { useEffect } from "react";
import { mountWorkspace } from "../workspace";
import { updateNavigation } from "../navigation";

export default function Workbench() {
  useEffect(() => {
    updateNavigation();
    window.addEventListener("hashchange", updateNavigation);
    return () => window.removeEventListener("hashchange", updateNavigation);
  }, []);
  useEffect(mountWorkspace, []);

  return <>
    <header className="topbar">
      <a className="brand" href="#workspace-task" aria-label="SilentOrchestra 홈">
        <span className="brand-mark" aria-hidden="true"><i></i></span>
        <span className="brand-copy"><strong>SilentOrchestra</strong></span>
      </a>
      <div className="top-actions">
        <span className="privacy-badge">로컬 실행</span>
        <span className="privacy-badge" id="osModeBadge">시뮬레이션 모드</span>

        <button className="ghost-button" id="tutorialButton" type="button">
          튜토리얼
        </button>
        <button className="ghost-button danger" id="resetButton" type="button">
          초기화
        </button>
      </div>
    </header>

    <div id="dashboardConnection" role="alert" hidden>
      대시보드 갱신 실패 — 표시된 정보는 최신이 아닐 수 있습니다. 자동
      재시도 중입니다.
      <button id="retryDashboard" type="button">지금 재시도</button>
    </div>

    <div className="workspace-heading">
      <div>
        <h2 id="pageTitle">제스처 학습</h2>
        <p id="pageDescription">몸짓과 행동을 연결하고, 새로운 패턴을 승인합니다.</p>
      </div>
      <a className="page-context" href="#workspace-context" id="taskContext">현재 활동 · 발표</a>
    </div>
    <main className="workspace">
      <section id="workspace-task" tabIndex={-1} className="center-stage workspace-page" aria-label="제스처 워크벤치">
        <section
          className="agent-stage"
          id="agentStage"
          aria-labelledby="stageTitle"
        >
          <div className="agent-copy">
            <span className="status-line"
              ><span className="agent-orb" id="agentOrb" aria-hidden="true"
                ><span className="orb-core"></span></span
              ><span id="agentStatus">입력 대기</span></span
            >
            <h1 id="stageTitle">몸짓을 선택해 주세요</h1>
            <p id="stageDescription">
              아래에서 몸짓을 선택한 뒤, 연결할 행동을 알려주세요.
            </p>
          </div>
          <div className="segmented task-activities" role="group" aria-label="학습할 활동">
            <button className="segment active" data-context="presentation" type="button" aria-pressed="true">발표</button>
            <button className="segment" data-context="music" type="button" aria-pressed="false">음악</button>
          </div>
          <div className="learning-strip">
            <span>현재 맥락의 학습 진행</span
            ><strong id="learningProgress" aria-live="polite">0/3</strong>
          </div>
        </section>

        <section className="gesture-console panel" aria-labelledby="gestureTitle">
          <div className="panel-heading">
            <div>
              <h2 id="gestureTitle">1. 몸짓 선택</h2>
              <p>좌우 손짓을 선택한 뒤 행동을 연결하세요.</p>
            </div>
            <span className="mode-pill" id="inputModePill">버튼 시뮬레이션</span>
          </div>
          <div className="gesture-grid" id="gestureGrid" tabIndex={-1}>
            <button
              className="gesture-button"
              data-motion="swipe"
              data-direction="right"
              data-label="오른쪽 손짓"
              type="button"
            >
              <span className="gesture-symbol" aria-hidden="true">→</span
              ><span
                ><strong>오른쪽 손짓</strong><small>Swipe right</small></span
              >
            </button>
            <button
              className="gesture-button"
              data-motion="swipe"
              data-direction="left"
              data-label="왼쪽 손짓"
              type="button"
            >
              <span className="gesture-symbol" aria-hidden="true">←</span
              ><span><strong>왼쪽 손짓</strong><small>Swipe left</small></span>
            </button>
          </div>
          <div id="confirmationControls" hidden>
          <p className="confirmation-hint" id="confirmationHint">확인 몸짓 · 제안이나 실행 결과가 있을 때 사용하세요.</p>
          <div className="gesture-grid confirmation-grid" role="group" aria-labelledby="confirmationHint">
            <button
              className="gesture-button"
              data-motion="open_palm"
              data-direction="none"
              data-label="손바닥 펼치기"
              type="button"
            >
              <span className="gesture-symbol" aria-hidden="true">▢</span
              ><span
                ><strong>손바닥 펼치기</strong><small>승인 / 맞아요</small></span
              >
            </button>
            <button
              className="gesture-button"
              data-motion="circle"
              data-direction="clockwise"
              data-label="원형 움직임"
              type="button"
            >
              <span className="gesture-symbol" aria-hidden="true">○</span
              ><span><strong>원형 움직임</strong><small>거절 / 아니에요</small></span>
            </button>
          </div>
          </div>
        </section>

        <section
          className="teaching-card panel"
          hidden
          id="teachingCard"
          tabIndex={-1}
          aria-labelledby="teachingTitle"
          aria-live="polite"
        >
          <div className="teaching-state">
            <span className="teaching-icon" aria-hidden="true">02</span>
            <div>
              <h2 id="teachingTitle">연결할 행동을 선택하세요</h2>
              <p id="teachingDescription">
                학습 전에는 아무 동작도 자동 실행하지 않습니다.
              </p>
            </div>
          </div>
          <div className="action-buttons" id="actionButtons"></div>
          <button className="secondary-button" id="repeatGesture" type="button" hidden>같은 몸짓 다시 입력</button>
        </section>
        <section
          className="panel suggestion-panel"
          hidden
          id="suggestionPanel"
          tabIndex={-1}
          aria-labelledby="suggestionTitle"
        >
          <div className="panel-heading">
            <div>
              <h2 id="suggestionTitle">학습 제안 확인</h2>
              <p>승인한 연결만 자동 실행합니다.</p>
            </div>
          </div>
          <div id="suggestionContent" className="suggestion-content">
            <div className="empty-state">
              <span aria-hidden="true">—</span>
              <p>
                같은 몸짓과 후속 행동이 3회 반복되면 Agent가 기억을 제안합니다.
              </p>
            </div>
          </div>
        </section>

        <details className="camera-console panel">
          <summary id="cameraTitle">카메라로 몸짓 입력 <span className="mode-pill" id="cameraMode">카메라 꺼짐</span></summary>
          <div className="camera-content">
          <div className="panel-heading">
            <div>
              <p>영상은 이 브라우저에서만 처리하고 저장하거나 전송하지 않습니다.</p>
            </div>
          </div>
          <div className="camera-preview" id="cameraPreview" data-state="idle">
            <video
              id="cameraVideo"
              autoPlay
              muted
              playsInline
              aria-label="로컬 카메라 미리보기"
            ></video>
            <div className="camera-preview-copy" id="cameraPreviewCopy">
              <strong>카메라가 꺼져 있습니다</strong>
              <span>시작하면 이 페이지에서만 미리보기를 표시합니다.</span>
            </div>
            <span className="camera-live" id="cameraLive" hidden>LIVE</span>
          </div>
          <div className="camera-controls">
            <button className="secondary-button" id="startCameraButton" type="button">
              카메라 시작
            </button>
            <button
              className="secondary-button"
              id="stopCameraButton"
              type="button"
              disabled
            >
              카메라 중지
            </button>
            <label className="camera-device" htmlFor="cameraDeviceSelect">
              입력 장치
              <select id="cameraDeviceSelect" disabled>
                <option value="">카메라 시작 후 선택</option>
              </select>
            </label>
            <p id="cameraStatus" role="status" aria-live="polite">
              카메라 권한을 요청하지 않았습니다.
            </p>
          </div>
          </div>
        </details>


      </section>

      <aside id="workspace-context" tabIndex={-1} className="column left-column workspace-page" hidden aria-label="현재 맥락">
        <section className="panel context-panel" aria-labelledby="contextTitle">
          <div className="panel-heading">
            <div>
              <p>현재 맥락</p>
              <h2 id="contextTitle">발표</h2>
            </div>
            <span className="context-live"><i aria-hidden="true"></i>선택됨</span>
          </div>
          <div className="context-app">
            <span className="app-icon" id="appIcon" aria-hidden="true">P</span>
            <div>
              <strong id="activeApp">PowerPoint</strong
              ><small id="contextMeta">회의실 / 노트북</small>
            </div>
          </div>
          <div className="segmented" role="group" aria-label="상황 선택">
            <button
              className="segment active"
              data-context="presentation"
              type="button"
              aria-pressed="true"
            >
              발표
            </button>
            <button
              className="segment"
              data-context="music"
              type="button"
              aria-pressed="false"
            >
              음악
            </button>
          </div>
        </section>

        <section
          className="panel interpretation-panel"
          aria-labelledby="interpretationTitle"
        >
          <div className="panel-heading">
            <h2 id="interpretationTitle">이 맥락에서의 해석</h2>
          </div>
          <div id="interpretationList" className="interpretation-list">
            <div className="empty-mini">
              이 상황에서 학습된 몸짓이 아직 없습니다.
            </div>
          </div>
        </section>

        <section className="panel privacy-panel" aria-labelledby="privacyTitle">
          <div className="privacy-title">
            <h2 id="privacyTitle">개인정보 보호</h2>
          </div>
          <div className="privacy-flow" aria-label="개인정보 보호 처리 흐름">
            <span>카메라</span><b aria-hidden="true">→</b
            ><span>몸짓 특징</span><b aria-hidden="true">→</b
            ><span>영상 폐기</span>
          </div>
          <ul className="check-list" id="privacyChecklist">
            <li>영상 저장 <strong>안 함</strong></li>
            <li>얼굴 인식 <strong>안 함</strong></li>
            <li>영상 업로드 <strong>안 함</strong></li>
          </ul>
          <p className="privacy-note" id="privacyNote"></p>
        </section>
      </aside>

      <aside id="workspace-memory" tabIndex={-1} className="column right-column workspace-page" hidden aria-label="학습 근거">
        <section className="panel metrics-panel" aria-label="학습 지표">
          <div className="metric">
            <span>관찰한 몸짓</span><strong id="metricObservations">0</strong>
          </div>
          <div className="metric">
            <span>학습한 기억</span><strong id="metricMemories">0</strong>
          </div>
          <div className="metric">
            <span>대기 중 제안</span><strong id="metricPending">0</strong>
          </div>
        </section>

        <section className="panel memory-panel" aria-labelledby="memoryTitle">
          <div className="panel-heading">
            <div>
              <h2 id="memoryTitle">개인 제스처 기억</h2>
              <p id="memoryPanelDescription">승인된 연결만 자동 실행합니다.</p>
            </div>
            <span className="count-badge" id="memoryCount">0</span>
          </div>
          <div id="memoryList" className="memory-list">
            <div className="empty-state small">
              <p>아직 기억된 몸짓이 없습니다.</p>
            </div>
          </div>
        </section>

        <section className="panel event-panel" aria-labelledby="eventTitle">
          <div className="panel-heading">
            <div>
              <h2 id="eventTitle">최근 이벤트</h2>
              <p>학습과 실행 기록</p>
            </div>
          </div>
          <div id="eventList" className="event-list">
            <div className="empty-mini">이벤트를 기다리는 중입니다.</div>
          </div>
        </section>

        <section className="panel audit-panel" aria-labelledby="auditTitle">
          <div className="panel-heading">
            <div>
              <h2 id="auditTitle">실행 감사 로그</h2>
              <p>자동 실행의 판단 근거와 결과</p>
            </div>
          </div>
          <div id="auditList" className="audit-list">
            <div className="empty-mini">자동 실행된 기록이 아직 없습니다.</div>
          </div>
        </section>
      </aside>
    </main>

    <dialog
      className="action-overlay"
      id="actionOverlay"
      aria-labelledby="overlayAction"
      aria-describedby="overlayConfidence"
    >
      <span className="overlay-gesture" id="overlayGesture" aria-hidden="true"
        >→</span
      >
      <strong id="overlayAction">다음 슬라이드</strong>
      <small id="overlayConfidence">Learned gesture / 94%</small>
      <button className="ghost-button overlay-close" id="closeActionOverlay" type="button" aria-label="실행 결과 닫기">닫기</button>
      <div className="feedback-row" id="feedbackRow">
        <button className="primary-button" type="button" data-feedback="CORRECT">
          맞아요
        </button>
        <button
          className="secondary-button"
          type="button"
          data-feedback="WRONG_ACTION"
        >
          아니에요
        </button>
      </div>
    </dialog>

    <dialog
      className="tutorial-overlay"
      id="tutorialOverlay"
      aria-labelledby="tutorialTitle"
    >
      <div className="tutorial-slides" id="tutorialSlides">
        <section className="tutorial-slide" data-slide="0">
          <span className="tutorial-step">시작하기</span>
          <h2 id="tutorialTitle">SilentOrchestra 사용법</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-0-overview.png"
              alt="SilentOrchestra 워크벤치 화면 전체 미리보기"
            />
          </div>
          <p>
            정해진 제스처를 외우지 않아도, 여러분의 몸짓 습관을 스스로 학습하는
            AI 에이전트입니다. 5단계로 빠르게 익혀보세요.
          </p>
        </section>
        <section className="tutorial-slide" data-slide="1" hidden>
          <span className="tutorial-step">1단계</span>
          <h2>몸짓을 선택하세요</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-1-gesture.png"
              alt="몸짓 선택 패널에서 오른쪽·왼쪽 손짓으로 학습을 시작하는 화면"
            />
          </div>
          <p>
            좌우 손짓(→ ←)으로 학습을 시작하세요. 손바닥(▢)은 승인·정답, 원형(○)은 거절·오답을 확인하는 전용 몸짓입니다.
          </p>
        </section>
        <section className="tutorial-slide" data-slide="2" hidden>
          <span className="tutorial-step">2단계</span>
          <h2>카메라로도 인식돼요</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-2-camera.png"
              alt="카메라 손짓 인식 패널이 실시간으로 손짓을 분석하는 화면"
            />
          </div>
          <p>
            "카메라 손짓 인식"에서 카메라 시작을 누르면 좌우 스와이프·손바닥
            펼치기·원형 움직임을 이 브라우저에서만 분석합니다. 영상은 저장하거나
            서버로 전송하지 않으며, 버튼과 동일하게 학습됩니다.
          </p>
        </section>
        <section className="tutorial-slide" data-slide="3" hidden>
          <span className="tutorial-step">3단계</span>
          <h2>후속 행동을 알려주세요</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-3-teach.png"
              alt="몸짓 관찰 완료 후 현재 활동에 맞는 행동을 선택하는 화면"
            />
          </div>
          <p>
            몸짓 직후 실제로 하려던 행동(다음 슬라이드, 다음 곡 등)을 선택하면
            Agent가 몸짓과 행동을 연결해 학습합니다.
          </p>
        </section>
        <section className="tutorial-slide" data-slide="4" hidden>
          <span className="tutorial-step">4단계</span>
          <h2>패턴 제안을 확인하세요</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-4-suggestion.png"
              alt="이 몸짓을 다음 슬라이드로 기억할지 묻는 새로운 패턴 제안 카드 화면"
            />
          </div>
          <p>
            같은 몸짓 뒤에 같은 행동이 3회 반복되면 Agent가 "이 몸짓을
            기억할까요?"라고 먼저 제안합니다. 승인해야만 자동 실행이 시작됩니다.
          </p>
        </section>
        <section className="tutorial-slide" data-slide="5" hidden>
          <span className="tutorial-step">5단계</span>
          <h2>자동 실행과 피드백</h2>
          <div className="tutorial-shot-frame">
            <img
              className="tutorial-shot"
              src="/assets/tutorial/slide-5-execution.png"
              alt="자동 실행 후 맞아요/아니에요 피드백 버튼이 있는 오버레이 화면"
            />
          </div>
          <p>
            승인 후에는 같은 몸짓에서 자동으로 행동이 실행됩니다. 결과가
            맞았는지 "맞아요/아니에요"로 피드백을 주면 신뢰도가 계속 갱신됩니다.
          </p>
        </section>
      </div>
      <div
        className="tutorial-dots"
        id="tutorialDots"
        role="group"
        aria-label="튜토리얼 단계"
      ></div>
      <div className="tutorial-footer">
        <label className="tutorial-hide">
          <input type="checkbox" id="tutorialHideToday" />
          오늘 하루 보지 않기
        </label>
        <div className="tutorial-actions">
          <button className="ghost-button" type="button" id="tutorialSkip">
            건너뛰기
          </button>
          <button className="ghost-button" type="button" id="tutorialPrev" hidden>
            이전
          </button>
          <button className="primary-button" type="button" id="tutorialNext">
            다음
          </button>
        </div>
      </div>
    </dialog>

    <nav className="floating-navigation" aria-label="주 메뉴">
      {[
        ["task", "작업", "M4 4h16v12H4z M8 20h8 M12 16v4"],
        ["context", "맥락", "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0"],
        ["memory", "기억", "M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5"],
      ].map(([page, label, path]) => (
        <a key={page} href={`#workspace-${page}`} aria-current={page === "task" ? "page" : undefined}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={path} />
          </svg>
          <span>{label}</span>
        </a>
      ))}
    </nav>
    <div className="toast" id="toast" role="status" aria-live="polite"></div>
  </>;
}

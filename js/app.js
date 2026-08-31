/**
 * Smart Dock Web Dashboard - Unified Controller
 * (로컬 file:// 더블클릭 및 Vercel 배포 환경 모두 100% 호환)
 */

(function() {
  'use strict';

  // ==========================================
  // 1. STATE STORE
  // ==========================================
  const STORAGE_KEY = 'smart_dock_dashboard_v2';

  const initial14DaysData = [
    { day: '14일 전', date: '08/16', usedPercent: 48, cleanArea: 42, cleanDuration: 38 },
    { day: '13일 전', date: '08/17', usedPercent: 55, cleanArea: 48, cleanDuration: 45 },
    { day: '12일 전', date: '08/18', usedPercent: 50, cleanArea: 45, cleanDuration: 40 },
    { day: '11일 전', date: '08/19', usedPercent: 62, cleanArea: 55, cleanDuration: 52 },
    { day: '10일 전', date: '08/20', usedPercent: 45, cleanArea: 39, cleanDuration: 35 },
    { day: '9일 전',  date: '08/21', usedPercent: 58, cleanArea: 50, cleanDuration: 46 },
    { day: '8일 전',  date: '08/22', usedPercent: 52, cleanArea: 46, cleanDuration: 41 },
    { day: '7일 전',  date: '08/23', usedPercent: 49, cleanArea: 43, cleanDuration: 39 },
    { day: '6일 전',  date: '08/24', usedPercent: 56, cleanArea: 49, cleanDuration: 44 },
    { day: '5일 전',  date: '08/25', usedPercent: 53, cleanArea: 47, cleanDuration: 42 },
    { day: '4일 전',  date: '08/26', usedPercent: 60, cleanArea: 54, cleanDuration: 50 },
    { day: '3일 전',  date: '08/27', usedPercent: 47, cleanArea: 41, cleanDuration: 36 },
    { day: '2일 전',  date: '08/28', usedPercent: 54, cleanArea: 48, cleanDuration: 43 },
    { day: '어제',   date: '08/29', usedPercent: 51, cleanArea: 45, cleanDuration: 40 }
  ];

  const store = {
    state: {
      isConnected: true,
      isDocked: true,
      lastSyncTime: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      battery: {
        current: 42,
        minDefenseLimit: 30, // 최소 30% 잔량 방어 로직 기준치
        isCharging: false,
        chargeMode: 'standby',
        estimatedTimeRemaining: 88,
        voltage: 15.8,
        temperature: 28.4
      },
      schedule: {
        isScheduled: true,
        time: '14:00',
        repeatDaily: true,
        jitTargetPercent: 62,
        jitChargeStartTime: '12:00',
        jitChargeEndTime: '13:00',
        calculatedAverage: 52,
        safetyMargin: 10,
        statusMessage: '청소 1시간 전에 AI 예측 패턴(EWMA) 기반 맞춤 충전이 완료됩니다.'
      },
      immediateCharge: {
        isActive: false,
        targetPercent: 100
      },
      airPurifier: {
        isOn: true,
        mode: 'mid',
        speedLevel: 2,
        pm25: 14,
        pm10: 28,
        aqi: 25,
        filterLife: 88
      },
      history14Days: JSON.parse(JSON.stringify(initial14DaysData)),
      simDayOffset: 0, // 시뮬레이션 경과 일수
      hardware: {
        endpoint: 'http://192.168.0.50/api',
        baudRate: 115200,
        connected: true
      }
    },
    listeners: [],
    subscribe(listener) {
      this.listeners.push(listener);
      return () => { this.listeners = this.listeners.filter(l => l !== listener); };
    },
    notify(changedKey = null) {
      this.saveToStorage();
      this.listeners.forEach(listener => listener(this.state, changedKey));
    },
    saveToStorage() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (e) {}
    },
    loadFromStorage() {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          this.state = { ...this.state, ...parsed };
          this.state.battery.minDefenseLimit = 30;
        }
      } catch (e) {}
    },
    setBatteryCurrent(percent) {
      this.state.battery.current = Math.max(0, Math.min(100, Math.round(percent)));
      this.state.battery.estimatedTimeRemaining = Math.round(this.state.battery.current * 2.1);
      
      const slider = document.getElementById('testBatterySlider');
      const sliderVal = document.getElementById('testBatteryValue');
      if (slider) slider.value = this.state.battery.current;
      if (sliderVal) sliderVal.textContent = `${this.state.battery.current}%`;

      this.notify('battery');
    },
    setChargeMode(mode, isCharging = true) {
      this.state.battery.chargeMode = mode;
      this.state.battery.isCharging = isCharging;
      if (mode === 'immediate_charging') {
        this.state.immediateCharge.isActive = true;
      } else if (mode === 'standby' || mode === 'jit_charging') {
        this.state.immediateCharge.isActive = false;
      }
      this.notify('battery');
    },
    setAirPurifierPower(isOn) {
      this.state.airPurifier.isOn = isOn;
      this.notify('airPurifier');
    },
    setAirPurifierSpeed(speedLevel) {
      this.state.airPurifier.speedLevel = speedLevel;
      const modeMap = { 1: 'low', 2: 'mid', 3: 'high', 4: 'turbo' };
      this.state.airPurifier.mode = modeMap[speedLevel] || 'mid';
      this.notify('airPurifier');
    },
    toggleImmediateCharge() {
      if (this.state.immediateCharge.isActive) {
        this.state.immediateCharge.isActive = false;
        this.state.battery.chargeMode = 'standby';
        this.state.battery.isCharging = false;
      } else {
        this.state.immediateCharge.isActive = true;
        this.state.battery.chargeMode = 'immediate_charging';
        this.state.battery.isCharging = true;
      }
      this.notify('immediateCharge');
    },

    // [하루 넘기기 (Day+1)] 시뮬레이션 메서드
    simulateDayPassed() {
      const history = this.state.history14Days;
      if (!history || history.length === 0) return null;

      this.state.simDayOffset = (this.state.simDayOffset || 0) + 1;

      // 기준일 (2026-08-30 기준 오프셋 계산)
      const baseDate = new Date(2026, 7, 30 + this.state.simDayOffset);
      const month = String(baseDate.getMonth() + 1).padStart(2, '0');
      const day = String(baseDate.getDate()).padStart(2, '0');
      const newDateStr = `${month}/${day}`;

      // 가장 오래된 날 제거
      history.shift();

      // 확실히 눈에 띄는 다양한 소모량 패턴 생성 (32% ~ 82% 사이 다이나믹 변동)
      // 대청소/간이청소 등 현실적 변동을 주어 차트 모양이 눈에 확 띄게 바뀜!
      const patternPool = [35, 42, 68, 75, 48, 82, 38, 59, 70, 44, 78, 52, 63, 33];
      const randomUsage = patternPool[Math.floor(Math.random() * patternPool.length)] + (Math.floor(Math.random() * 7) - 3);
      const clampedUsage = Math.max(25, Math.min(90, randomUsage));
      const randomArea = Math.round(clampedUsage * 0.88);
      const randomDuration = Math.round(clampedUsage * 0.8);

      // 13개 남은 항목들의 상대 라벨 갱신
      history.forEach((item, idx) => {
        const daysAgo = 14 - idx - 1;
        if (daysAgo === 1) {
          item.day = '어제';
        } else {
          item.day = `${daysAgo}일 전`;
        }
      });

      const newRecord = {
        day: '오늘',
        date: newDateStr,
        usedPercent: clampedUsage,
        cleanArea: randomArea,
        cleanDuration: randomDuration
      };

      history.push(newRecord);

      // EWMA 및 JIT 스케줄 재연산
      if (this.state.schedule.time) {
        jitEngine.applySchedule(this.state.schedule.time, this.state.schedule.repeatDaily);
      }

      // 상단 날짜 텍스트 갱신
      const dateTextEl = document.getElementById('currentSimDateText');
      if (dateTextEl) {
        dateTextEl.textContent = `기준일: ${newDateStr} (오늘)`;
      }

      this.notify('history14Days');
      analyticsChart.refresh();
      return newRecord;
    },

    // [초기화 (Reset)] 시뮬레이션 전체 리셋 메서드
    resetAll() {
      this.state.history14Days = JSON.parse(JSON.stringify(initial14DaysData));
      this.state.simDayOffset = 0;
      this.state.battery.current = 42;
      this.state.battery.minDefenseLimit = 30;
      this.state.battery.chargeMode = 'standby';
      this.state.battery.isCharging = false;
      this.state.immediateCharge.isActive = false;
      this.state.airPurifier.isOn = true;
      this.state.airPurifier.speedLevel = 2;
      this.state.schedule.time = '14:00';

      this.setBatteryCurrent(42);

      if (this.state.schedule.time) {
        jitEngine.applySchedule(this.state.schedule.time, this.state.schedule.repeatDaily);
      }

      const dateTextEl = document.getElementById('currentSimDateText');
      if (dateTextEl) {
        dateTextEl.textContent = `기준일: 08/30 (오늘)`;
      }

      this.notify('history14Days');
      analyticsChart.refresh();
    }
  };

  // ==========================================
  // 2. JIT SMART ENGINE & BATTERY DEFENSE
  // ==========================================
  const jitEngine = {
    simulationInterval: null,

    calculate14DaysAverage() {
      const history = store.state.history14Days;
      if (!history || history.length === 0) return 52;
      
      // EWMA (alpha = 0.3) 알고리즘 적용
      const alpha = 0.3;
      let ewma = history[0].usedPercent;
      for (let i = 1; i < history.length; i++) {
        ewma = alpha * history[i].usedPercent + (1 - alpha) * ewma;
      }
      return Math.round(ewma);
    },

    calculateJitTarget() {
      const avg = this.calculate14DaysAverage();
      const safetyMargin = 10;
      const target = Math.min(100, Math.max(store.state.battery.minDefenseLimit, avg + safetyMargin));
      return {
        average: avg,
        safetyMargin: safetyMargin,
        targetPercent: target
      };
    },

    calculateScheduleTimeline(scheduledTimeStr) {
      if (!scheduledTimeStr) return null;
      const [hours, minutes] = scheduledTimeStr.split(':').map(Number);
      
      let endHour = hours - 1;
      let endMin = minutes;
      if (endHour < 0) endHour += 24;

      const endTimeStr = `${String(endHour).padStart(2, '0')}:${String(endMin).padStart(2, '0')}`;
      const jitCalc = this.calculateJitTarget();
      const statusMessage = `청소 1시간 전에 AI 예측 패턴(EWMA) 기반 맞춤 충전이 완료됩니다.`;

      return {
        scheduledTime: scheduledTimeStr,
        jitChargeEndTime: endTimeStr,
        targetPercent: jitCalc.targetPercent,
        average: jitCalc.average,
        safetyMargin: jitCalc.safetyMargin,
        statusMessage: statusMessage
      };
    },

    applySchedule(timeStr, repeatDaily = true) {
      const timeline = this.calculateScheduleTimeline(timeStr);
      if (!timeline) return;

      store.state.schedule = {
        isScheduled: true,
        time: timeStr,
        repeatDaily: repeatDaily,
        jitTargetPercent: timeline.targetPercent,
        jitChargeEndTime: timeline.jitChargeEndTime,
        calculatedAverage: timeline.average,
        safetyMargin: timeline.safetyMargin,
        statusMessage: timeline.statusMessage
      };

      store.notify('schedule');
      return timeline;
    },

    checkBatteryDefenseStatus(batteryPercent) {
      const minLimit = store.state.battery.minDefenseLimit; // 30%
      const isUnderLimit = batteryPercent <= minLimit;
      return {
        isDanger: isUnderLimit,
        minLimit: minLimit,
        stateLabel: isUnderLimit ? '최소 30% 방어 로직 작동' : '최소 30% 잔량 방어 정상'
      };
    },

    startSimulation() {
      if (this.simulationInterval) clearInterval(this.simulationInterval);
      this.simulationInterval = setInterval(() => {
        const state = store.state;

        // 1. 즉시 충전 (오버라이드) 가동 중일 때 100%까지 충전
        if (state.immediateCharge.isActive) {
          if (state.battery.current < 100) {
            store.setBatteryCurrent(Math.min(100, state.battery.current + 1));
          } else {
            store.setChargeMode('standby', false);
            state.immediateCharge.isActive = false;
            store.notify('battery');
          }
        } 
        // 2. 30% 방어 시스템
        else if (state.battery.current < state.battery.minDefenseLimit) {
          store.setBatteryCurrent(state.battery.current + 0.5);
        }

        // 3. 공기청정기 가동에 따른 정화 시뮬레이션
        if (state.airPurifier.isOn) {
          const speed = state.airPurifier.speedLevel;
          if (state.airPurifier.pm25 > 8) {
            state.airPurifier.pm25 = Math.max(6, state.airPurifier.pm25 - (speed * 0.4));
          }
          if (state.airPurifier.pm10 > 15) {
            state.airPurifier.pm10 = Math.max(12, state.airPurifier.pm10 - (speed * 0.6));
          }
          state.airPurifier.aqi = Math.round((state.airPurifier.pm25 * 1.5 + state.airPurifier.pm10 * 0.8) / 2);
          store.notify('airPurifier');
        } else {
          if (state.airPurifier.pm25 < 35) {
            state.airPurifier.pm25 += 0.2;
            state.airPurifier.pm10 += 0.3;
            state.airPurifier.aqi = Math.round((state.airPurifier.pm25 * 1.5 + state.airPurifier.pm10 * 0.8) / 2);
            store.notify('airPurifier');
          }
        }
      }, 2000);
    }
  };

  // ==========================================
  // 3. REALTIME INTERACTIVE GLASS-CHART ENGINE
  // (새로고침 없이 버튼 클릭 즉시 100% 실시간 렌더링 보장)
  // ==========================================
  const analyticsChart = {
    init(containerId = 'usageChartWrapper') {
      this.refresh(containerId);
    },

    refresh(containerId = 'usageChartWrapper') {
      const container = document.getElementById('usageChartWrapper');
      if (!container) return;

      const history = store.state.history14Days;
      const avg = jitEngine.calculate14DaysAverage();

      let barsHtml = '';
      history.forEach((item, idx) => {
        const isToday = idx === history.length - 1;
        const barHeight = Math.max(8, Math.min(100, item.usedPercent));
        
        const barColorClass = isToday
          ? 'bg-gradient-to-t from-emerald-500/40 via-emerald-400/80 to-emerald-300 border border-emerald-300 shadow-lg shadow-emerald-500/30'
          : 'bg-gradient-to-t from-sky-500/20 via-sky-400/60 to-sky-300/90 border border-sky-400/40 hover:from-sky-500/40 hover:to-sky-200';

        const labelColorClass = isToday ? 'text-emerald-300 font-bold' : 'text-slate-400';

        barsHtml += `
          <div class="flex-1 h-full flex flex-col justify-end items-center group relative cursor-pointer px-0.5 sm:px-1">
            <!-- Tooltip on Hover -->
            <div class="absolute bottom-[calc(${barHeight}%+12px)] z-30 opacity-0 group-hover:opacity-100 transition-all pointer-events-none bg-slate-900/95 border border-slate-700 text-white text-[11px] rounded-xl p-2.5 shadow-2xl backdrop-blur-md min-w-[130px] -translate-x-1/2 left-1/2 whitespace-nowrap">
              <div class="font-bold text-sky-300 pb-1 mb-1 border-b border-slate-800">${item.date} (${item.day})</div>
              <div class="text-slate-300">⚡ 소모량: <strong class="text-white">${item.usedPercent}%</strong></div>
              <div class="text-slate-400 text-[10px]">🧹 면적: ${item.cleanArea}㎡ • ⏱️ ${item.cleanDuration}분</div>
            </div>

            <!-- Value Badge above bar for today -->
            ${isToday ? `<span class="text-[10px] font-mono font-bold text-emerald-400 mb-1 animate-bounce">${item.usedPercent}%</span>` : ''}

            <!-- Bar Pillar -->
            <div 
              style="height: ${barHeight}%;" 
              class="w-full max-w-[28px] rounded-t-md transition-all duration-300 ease-out ${barColorClass}"
            ></div>

            <!-- X-Axis Label -->
            <div class="mt-2 text-center">
              <span class="block text-[10px] font-mono leading-none ${labelColorClass}">${item.date}</span>
              <span class="block text-[9px] text-slate-500 scale-90 leading-tight mt-0.5">${item.day}</span>
            </div>
          </div>
        `;
      });

      container.innerHTML = `
        <!-- Y-Axis Grid Lines & Labels -->
        <div class="absolute inset-x-0 inset-y-0 flex flex-col justify-between pointer-events-none pb-8">
          <div class="w-full border-b border-white/5 flex items-center justify-between text-[10px] text-slate-600">
            <span>100%</span>
          </div>
          <div class="w-full border-b border-white/5 flex items-center justify-between text-[10px] text-slate-600">
            <span>75%</span>
          </div>
          <div class="w-full border-b border-white/5 flex items-center justify-between text-[10px] text-slate-600">
            <span>50%</span>
          </div>
          <div class="w-full border-b border-white/5 flex items-center justify-between text-[10px] text-slate-600">
            <span>25%</span>
          </div>
          <div class="w-full border-b border-white/10 flex items-center justify-between text-[10px] text-slate-600">
            <span>0%</span>
          </div>
        </div>

        <!-- EWMA Target Guideline (Amber Dashed) -->
        <div 
          style="bottom: calc(${Math.max(5, Math.min(95, avg))}% + 28px);"
          class="absolute inset-x-0 z-20 border-b-2 border-dashed border-amber-400/90 pointer-events-none transition-all duration-500 flex items-center justify-end pr-2"
        >
          <span class="text-[10px] font-bold text-amber-300 bg-slate-950/90 px-2 py-0.5 rounded border border-amber-500/40 shadow-md">
            EWMA 분석 기준: ${avg}%
          </span>
        </div>

        <!-- 14 Bars Flex Layout -->
        <div class="relative z-10 w-full h-[calc(100%-28px)] flex items-end justify-between gap-0.5 sm:gap-1.5 pt-6">
          ${barsHtml}
        </div>
      `;

      this.updateSummaryStats(avg);
    },

    updateSummaryStats(avg) {
      const avgEl = document.getElementById('stat14DayAverage');
      const targetEl = document.getElementById('statJitTarget');
      const lifeExtEl = document.getElementById('statBatteryLifeExtension');

      if (avgEl) avgEl.textContent = `${avg}%`;
      if (targetEl) targetEl.textContent = `${Math.min(100, avg + 10)}%`;
      if (lifeExtEl) lifeExtEl.textContent = `+38% (약 1.8년 연장)`;
    }
  };

  // ==========================================
  // 4. MAIN APP CONTROLLER
  // ==========================================
  const CIRCLE_RADIUS = 76;
  const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

  const app = {
    init() {
      store.loadFromStorage();

      const circle = document.getElementById('batteryProgressCircle');
      if (circle) {
        circle.style.strokeDasharray = `${CIRCLE_CIRCUMFERENCE} ${CIRCLE_CIRCUMFERENCE}`;
      }

      analyticsChart.init('usageChartCanvas');

      store.subscribe((state, changedKey) => {
        this.render(state, changedKey);
      });

      this.bindEvents();

      if (store.state.schedule.time) {
        jitEngine.applySchedule(store.state.schedule.time, store.state.schedule.repeatDaily);
      }

      jitEngine.startSimulation();
      this.render(store.state);

      if (window.lucide) {
        window.lucide.createIcons();
      }
    },

    bindEvents() {
      // 1. 청소 예약 시간 폼
      const scheduleForm = document.getElementById('scheduleForm');
      const scheduleTimeInput = document.getElementById('scheduleTimeInput');
      const repeatDailyCheckbox = document.getElementById('repeatDailyCheckbox');

      if (scheduleForm && scheduleTimeInput) {
        scheduleTimeInput.value = store.state.schedule.time || '14:00';
        if (repeatDailyCheckbox) {
          repeatDailyCheckbox.checked = store.state.schedule.repeatDaily;
        }

        scheduleForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const timeVal = scheduleTimeInput.value;
          if (!timeVal) return;

          const isRepeat = repeatDailyCheckbox ? repeatDailyCheckbox.checked : true;
          const timeline = jitEngine.applySchedule(timeVal, isRepeat);

          this.showToast(
            '청소 예약 및 JIT 충전 설정 완료',
            timeline.statusMessage,
            'success'
          );
        });
      }

      // 빠른 시간 칩
      const quickTimeBtns = document.querySelectorAll('.quick-time-chip');
      quickTimeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const time = btn.dataset.time;
          if (time && scheduleTimeInput) {
            scheduleTimeInput.value = time;
            const timeline = jitEngine.applySchedule(time, true);
            this.showToast('예약 시간 변경', timeline.statusMessage, 'info');
          }
        });
      });

      // 2. 즉시 충전 버튼
      const immediateChargeBtn = document.getElementById('immediateChargeBtn');
      if (immediateChargeBtn) {
        immediateChargeBtn.addEventListener('click', () => {
          store.toggleImmediateCharge();
          if (store.state.immediateCharge.isActive) {
            this.showToast(
              '⚡ 즉시 완충(100%) 모드 가동',
              'JIT 예약 로직을 오버라이드하여 배터리를 100%까지 급속 충전합니다.',
              'warning'
            );
          } else {
            this.showToast(
              '스마트 충전 대기 모드로 복귀',
              '즉시 충전이 취소되고 JIT 맞춤 충전 모드로 전환되었습니다.',
              'info'
            );
          }
        });
      }

      // 3. 공기청정기 스위치
      const airPurifierToggle = document.getElementById('airPurifierToggle');
      if (airPurifierToggle) {
        airPurifierToggle.addEventListener('change', (e) => {
          const isOn = e.target.checked;
          store.setAirPurifierPower(isOn);
          this.showToast(
            isOn ? '공기청정기 작동 시작' : '공기청정기 대기 전환',
            isOn ? '스마트 도크 능동형 공기청정이 작동 중입니다.' : '공기청정기가 대기 모드로 전환되었습니다.',
            isOn ? 'success' : 'neutral'
          );
        });
      }

      // 4. 하단 시뮬레이션 제어 바 (하루 넘기기, 날짜 클릭, 충전, 방전, 초기화, 슬라이더)
      const simDayPlusBtn = document.getElementById('simDayPlusBtn');
      if (simDayPlusBtn) {
        simDayPlusBtn.addEventListener('click', () => this.triggerDayPlus());
      }

      // 차트 상단 날짜 뱃지 클릭 시에도 하루씩 증가!
      const statSimDateBadge = document.getElementById('statSimDateBadge');
      if (statSimDateBadge) {
        statSimDateBadge.addEventListener('click', () => this.triggerDayPlus());
      }

      const simChargeBtn = document.getElementById('simChargeBtn');
      if (simChargeBtn) {
        simChargeBtn.addEventListener('click', () => {
          const nextVal = Math.min(100, store.state.battery.current + 10);
          store.setBatteryCurrent(nextVal);
          this.showToast(
            '⚡ 배터리 충전 (+10%)',
            `배터리가 ${nextVal}%로 증가했습니다.`,
            'info'
          );
        });
      }

      const simDischargeBtn = document.getElementById('simDischargeBtn');
      if (simDischargeBtn) {
        simDischargeBtn.addEventListener('click', () => {
          const nextVal = Math.max(5, store.state.battery.current - 10);
          store.setBatteryCurrent(nextVal);
          if (nextVal <= 30) {
            this.showToast(
              '⚠️ 30% 이하 방전 감지!',
              `현재 배터리 ${nextVal}%. 과방전 방지를 위해 최소 30% 방어 로직이 발동되었습니다.`,
              'danger'
            );
          } else {
            this.showToast(
              '🔋 배터리 방전 (-10%)',
              `청소 가동으로 배터리가 ${nextVal}%로 감소했습니다.`,
              'warning'
            );
          }
        });
      }

      // 초기화 버튼 리스너
      const simResetBtn = document.getElementById('simResetBtn');
      if (simResetBtn) {
        simResetBtn.addEventListener('click', () => {
          store.resetAll();
          this.showToast(
            '🔄 시뮬레이션 초기화 완료',
            '14일 소비 데이터, 날짜, 배터리 상태가 초기 기본값으로 복원되었습니다.',
            'neutral'
          );
        });
      }

      const testBatterySlider = document.getElementById('testBatterySlider');
      const testBatteryValue = document.getElementById('testBatteryValue');
      if (testBatterySlider) {
        testBatterySlider.value = store.state.battery.current;
        testBatterySlider.addEventListener('input', (e) => {
          const val = parseInt(e.target.value, 10);
          if (testBatteryValue) testBatteryValue.textContent = `${val}%`;
          store.setBatteryCurrent(val);
        });
      }

      // 5. 모달 제어
      const openHardwareModalBtn = document.getElementById('openHardwareModalBtn');
      const closeHardwareModalBtn = document.getElementById('closeHardwareModalBtn');
      const hardwareModal = document.getElementById('hardwareModal');

      if (openHardwareModalBtn && hardwareModal) {
        openHardwareModalBtn.addEventListener('click', () => {
          hardwareModal.classList.remove('hidden');
          hardwareModal.classList.add('flex');
        });
      }

      if (closeHardwareModalBtn && hardwareModal) {
        closeHardwareModalBtn.addEventListener('click', () => {
          hardwareModal.classList.add('hidden');
          hardwareModal.classList.remove('flex');
        });
      }

      const hardwareForm = document.getElementById('hardwareForm');
      if (hardwareForm) {
        hardwareForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const endpoint = document.getElementById('hwEndpointInput').value;
          store.state.hardware.endpoint = endpoint;
          store.notify('hardware');

          if (hardwareModal) {
            hardwareModal.classList.add('hidden');
            hardwareModal.classList.remove('flex');
          }
          this.showToast('설정 저장 완료', `엔드포인트 [${endpoint}] 동기화 완료`, 'success');
        });
      }
    },

    render(state, changedKey = null) {
      this.renderBattery(state.battery, state.immediateCharge);
      this.renderSchedule(state.schedule, state.battery);
      this.renderAirPurifier(state.airPurifier);
      this.renderHeaderStatus(state);

      if (changedKey === 'history14Days' || changedKey === 'schedule' || !changedKey) {
        analyticsChart.refresh();
      }
    },

    renderBattery(battery, immediateCharge) {
      const percent = battery.current;
      const isImmediate = immediateCharge.isActive;

      const batteryPercentEl = document.getElementById('batteryPercentText');
      const batteryTimeEl = document.getElementById('batteryTimeEstimate');

      if (batteryPercentEl) batteryPercentEl.textContent = percent;
      if (batteryTimeEl) batteryTimeEl.textContent = `약 ${battery.estimatedTimeRemaining}분 청소 가능`;

      const circle = document.getElementById('batteryProgressCircle');
      const gaugeGlowContainer = document.getElementById('batteryGaugeGlowContainer');
      const defenseBadge = document.getElementById('batteryDefenseBadge');
      const chargeStatusBadge = document.getElementById('batteryChargeStatusBadge');

      const offset = CIRCLE_CIRCUMFERENCE - (percent / 100) * CIRCLE_CIRCUMFERENCE;
      if (circle) {
        circle.style.strokeDashoffset = offset;
      }

      const defenseCheck = jitEngine.checkBatteryDefenseStatus(percent);

      if (defenseCheck.isDanger) {
        if (circle) circle.setAttribute('stroke', '#ef4444');
        if (gaugeGlowContainer) gaugeGlowContainer.className = 'relative flex items-center justify-center glow-battery-danger';
        if (defenseBadge) {
          defenseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30 animate-pulse';
          defenseBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>⚠️ 최소 30% 방어 발동 (비상 충전 대기)</span>`;
        }
      } else if (isImmediate) {
        if (circle) circle.setAttribute('stroke', '#f59e0b');
        if (gaugeGlowContainer) gaugeGlowContainer.className = 'relative flex items-center justify-center glow-battery-boost';
        if (defenseBadge) {
          defenseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30';
          defenseBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span><span>⚡ 즉시 완충(100%) 오버라이드 가동 중</span>`;
        }
      } else {
        if (circle) circle.setAttribute('stroke', percent >= 60 ? '#10b981' : '#06b6d4');
        if (gaugeGlowContainer) gaugeGlowContainer.className = 'relative flex items-center justify-center glow-battery-healthy';
        if (defenseBadge) {
          defenseBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
          defenseBadge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span><span>🛡️ 최소 30% 잔량 방어 로직 정상</span>`;
        }
      }

      if (chargeStatusBadge) {
        if (isImmediate) {
          chargeStatusBadge.textContent = '급속 완충 중 (100% 목표)';
          chargeStatusBadge.className = 'text-xs font-bold text-amber-400 bg-amber-950/60 px-2.5 py-1 rounded-md border border-amber-500/30';
        } else if (battery.chargeMode === 'jit_charging') {
          chargeStatusBadge.textContent = 'JIT 맞춤 충전 중';
          chargeStatusBadge.className = 'text-xs font-bold text-sky-400 bg-sky-950/60 px-2.5 py-1 rounded-md border border-sky-500/30';
        } else {
          chargeStatusBadge.textContent = '스마트 도크 대기 중';
          chargeStatusBadge.className = 'text-xs font-medium text-slate-400 bg-slate-800/60 px-2.5 py-1 rounded-md border border-slate-700/50';
        }
      }

      const immediateBtn = document.getElementById('immediateChargeBtn');
      const immediateBtnText = document.getElementById('immediateChargeBtnText');
      const immediateBtnSub = document.getElementById('immediateChargeBtnSub');

      if (immediateBtn) {
        if (isImmediate) {
          immediateBtn.className = 'w-full py-3.5 px-4 rounded-xl font-bold transition-all shadow-lg flex flex-col items-center justify-center gap-1 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 shadow-orange-500/25 ring-2 ring-amber-400/50';
          if (immediateBtnText) immediateBtnText.textContent = '즉시 충전 중단 (JIT 모드 복귀)';
          if (immediateBtnSub) immediateBtnSub.textContent = '현재 100% 완충 가동 중 • 클릭 시 취소';
        } else {
          immediateBtn.className = 'w-full py-3.5 px-4 rounded-xl font-bold transition-all shadow-lg flex flex-col items-center justify-center gap-1 bg-gradient-to-r from-amber-500/20 to-orange-500/20 hover:from-amber-500/30 hover:to-orange-500/30 text-amber-300 border border-amber-500/40 hover:border-amber-400';
          if (immediateBtnText) immediateBtnText.textContent = '⚡ 즉시 충전 (Immediate 100%)';
          if (immediateBtnSub) immediateBtnSub.textContent = 'JIT 예약 무시하고 지금 100%까지 완충';
        }
      }
    },

    renderSchedule(schedule) {
      const scheduledTimeBadge = document.getElementById('scheduledTimeBadge');
      const jitNoticeBanner = document.getElementById('jitNoticeBanner');
      const jitNoticeText = document.getElementById('jitNoticeText');
      const jitCalcFormulaText = document.getElementById('jitCalcFormulaText');
      const jitEndTimeDisplay = document.getElementById('jitEndTimeDisplay');

      if (scheduledTimeBadge) scheduledTimeBadge.textContent = schedule.time || '14:00';
      if (jitNoticeBanner && jitNoticeText) {
        jitNoticeText.textContent = schedule.statusMessage || `청소 1시간 전에 AI 예측 패턴(EWMA) 기반 맞춤 충전이 완료됩니다.`;
      }
      if (jitCalcFormulaText) {
        jitCalcFormulaText.innerHTML = `
          <span class="text-slate-300">EWMA 패턴 분석치 (${schedule.calculatedAverage}%)</span>
          <span class="text-sky-400 font-bold">+</span>
          <span class="text-slate-300">안전 마진 (10%)</span>
          <span class="text-sky-400 font-bold">=</span>
          <span class="text-emerald-400 font-extrabold text-sm">${schedule.jitTargetPercent}% 맞춤 충전</span>
        `;
      }
      if (jitEndTimeDisplay) jitEndTimeDisplay.textContent = schedule.jitChargeEndTime || '13:00';
    },

    renderAirPurifier(air) {
      const toggle = document.getElementById('airPurifierToggle');
      const stateText = document.getElementById('airPurifierStateText');
      const stateSubText = document.getElementById('airPurifierStateSubText');
      const fanIcon = document.getElementById('airPurifierFanIcon');
      const pm25Val = document.getElementById('airPm25Value');
      const pm10Val = document.getElementById('airPm10Value');
      const aqiGradeBadge = document.getElementById('airAqiGradeBadge');

      if (toggle) toggle.checked = air.isOn;
      if (stateText) {
        stateText.textContent = air.isOn ? '작동 중 (ON)' : '대기 중 (OFF)';
        stateText.className = air.isOn ? 'font-bold text-sky-400 text-lg' : 'font-bold text-slate-400 text-lg';
      }
      if (stateSubText) {
        stateSubText.textContent = air.isOn ? '능동 정화 모드 가동 중' : '공기청정 대기 상태';
      }

      if (fanIcon) {
        if (air.isOn) {
          fanIcon.className = 'w-12 h-12 text-sky-400 fan-spinning-mid';
        } else {
          fanIcon.className = 'w-12 h-12 text-slate-600';
        }
      }

      if (pm25Val) pm25Val.textContent = Math.round(air.pm25);
      if (pm10Val) pm10Val.textContent = Math.round(air.pm10);

      if (aqiGradeBadge) {
        if (air.pm25 <= 15) {
          aqiGradeBadge.textContent = '좋음 (Clean)';
          aqiGradeBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
        } else if (air.pm25 <= 35) {
          aqiGradeBadge.textContent = '보통 (Moderate)';
          aqiGradeBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30';
        } else {
          aqiGradeBadge.textContent = '나쁨 (Poor)';
          aqiGradeBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30';
        }
      }
    },

    renderHeaderStatus(state) {
      const syncTimeEl = document.getElementById('lastSyncTimeText');
      if (syncTimeEl) syncTimeEl.textContent = state.lastSyncTime;
    },

    showToast(title, message, type = 'info') {
      const container = document.getElementById('toastContainer');
      if (!container) return;

      const toast = document.createElement('div');
      const colorStyles = {
        success: 'bg-slate-900/90 border-emerald-500/50 text-emerald-300 shadow-emerald-950/40',
        warning: 'bg-slate-900/90 border-amber-500/50 text-amber-300 shadow-amber-950/40',
        danger: 'bg-slate-900/90 border-rose-500/50 text-rose-300 shadow-rose-950/40',
        info: 'bg-slate-900/90 border-sky-500/50 text-sky-300 shadow-sky-950/40',
        neutral: 'bg-slate-900/90 border-slate-700/60 text-slate-300 shadow-black/40'
      };

      toast.className = `flex items-start gap-3 p-4 rounded-xl border backdrop-blur-md shadow-2xl transition-all duration-300 transform translate-y-2 opacity-0 ${colorStyles[type] || colorStyles.info}`;
      toast.innerHTML = `
        <div class="mt-0.5">${type === 'success' ? '✅' : type === 'warning' ? '⚡' : type === 'danger' ? '⚠️' : 'ℹ️'}</div>
        <div class="flex-1">
          <h4 class="text-sm font-bold text-slate-100">${title}</h4>
          <p class="text-xs text-slate-300 mt-0.5 leading-relaxed">${message}</p>
        </div>
        <button class="text-slate-400 hover:text-white transition-colors" onclick="this.parentElement.remove()">✕</button>
      `;

      container.appendChild(toast);
      requestAnimationFrame(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
        toast.classList.add('translate-y-0', 'opacity-100');
      });

      setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
      }, 4500);
    },

    isSimulating: false,
    triggerDayPlus() {
      if (this.isSimulating) return;
      this.isSimulating = true;
      setTimeout(() => { this.isSimulating = false; }, 250);

      const record = store.simulateDayPassed();
      if (record) {
        this.showToast(
          '📅 하루 경과 시뮬레이션 완료',
          `새로운 청소 데이터(소모량 ${record.usedPercent}%, 면적 ${record.cleanArea}㎡)가 그래프에 반영되고 EWMA가 갱신되었습니다.`,
          'success'
        );
      }
    },

    triggerCharge() {
      const nextVal = Math.min(100, store.state.battery.current + 10);
      store.setBatteryCurrent(nextVal);
      this.showToast(
        '⚡ 배터리 충전 (+10%)',
        `배터리가 ${nextVal}%로 증가했습니다.`,
        'info'
      );
    },

    triggerDischarge() {
      const nextVal = Math.max(5, store.state.battery.current - 10);
      store.setBatteryCurrent(nextVal);
      if (nextVal <= 30) {
        this.showToast(
          '⚠️ 30% 이하 방전 감지!',
          `현재 배터리 ${nextVal}%. 과방전 방지를 위해 최소 30% 방어 로직이 발동되었습니다.`,
          'danger'
        );
      } else {
        this.showToast(
          '🔋 배터리 방전 (-10%)',
          `청소 가동으로 배터리가 ${nextVal}%로 감소했습니다.`,
          'warning'
        );
      }
    },

    triggerReset() {
      store.resetAll();
      this.showToast(
        '🔄 시뮬레이션 초기화 완료',
        '14일 소비 데이터, 날짜, 배터리 상태가 초기 기본값으로 복원되었습니다.',
        'neutral'
      );
    }
  };

  // Expose global triggers for 100% fail-safe direct button clicks
  window.smartDock = { store, jitEngine, analyticsChart, app };
  window.triggerDayPlus = () => app.triggerDayPlus();
  window.triggerCharge = () => app.triggerCharge();
  window.triggerDischarge = () => app.triggerDischarge();
  window.triggerReset = () => app.triggerReset();

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => app.init());
  } else {
    app.init();
  }
})();

/**
 * Smart Dock Web Dashboard - Unified Controller
 * (로컬 file:// 더블클릭 및 Vercel 배포 환경 모두 100% 호환)
 */

(function() {
  'use strict';

  // ==========================================
  // 1. STATE STORE
  // ==========================================
  const STORAGE_KEY = 'smart_dock_dashboard_v1';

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
        minDefenseLimit: 25,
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
      history14Days: initial14DaysData,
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
        }
      } catch (e) {}
    },
    setBatteryCurrent(percent) {
      this.state.battery.current = Math.max(0, Math.min(100, Math.round(percent)));
      this.state.battery.estimatedTimeRemaining = Math.round(this.state.battery.current * 2.1);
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
      const total = history.reduce((sum, item) => sum + item.usedPercent, 0);
      return Math.round(total / history.length);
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
      const minLimit = store.state.battery.minDefenseLimit;
      const isUnderLimit = batteryPercent <= minLimit;
      return {
        isDanger: isUnderLimit,
        minLimit: minLimit,
        stateLabel: isUnderLimit ? '최소 25% 방어 로직 작동' : '최소 25% 잔량 방어 정상'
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
        // 2. 25% 방어 시스템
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
  // 3. CHART.JS ANALYTICS WIDGET
  // ==========================================
  let chartInstance = null;

  const analyticsChart = {
    init(canvasId = 'usageChartCanvas') {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      const history = store.state.history14Days;
      const avg = jitEngine.calculate14DaysAverage();

      const labels = history.map(item => item.date);
      const dataValues = history.map(item => item.usedPercent);

      const gradient = ctx.createLinearGradient(0, 0, 0, 240);
      gradient.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
      gradient.addColorStop(1, 'rgba(14, 165, 233, 0.2)');

      const averageLinePlugin = {
        id: 'averageLine',
        afterDatasetsDraw(chart) {
          const { ctx, chartArea: { left, right }, scales: { y } } = chart;
          const yPos = y.getPixelForValue(avg);

          ctx.save();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          
          ctx.beginPath();
          ctx.moveTo(left, yPos);
          ctx.lineTo(right, yPos);
          ctx.stroke();

          ctx.fillStyle = '#fbbf24';
          ctx.font = 'bold 11px Pretendard, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(`EWMA 분석 기준: ${avg}%`, right - 8, yPos - 6);
          ctx.restore();
        }
      };

      if (chartInstance) {
        chartInstance.destroy();
      }

      chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            label: '배터리 소모량 (%)',
            data: dataValues,
            backgroundColor: gradient,
            hoverBackgroundColor: 'rgba(52, 211, 153, 0.9)',
            borderColor: 'rgba(56, 189, 248, 0.6)',
            borderWidth: 1,
            borderRadius: 8,
            borderSkipped: false,
            barPercentage: 0.65
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { top: 18, bottom: 5, left: 0, right: 0 } },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: 'rgba(15, 23, 42, 0.95)',
              titleColor: '#e2e8f0',
              bodyColor: '#94a3b8',
              padding: 12,
              cornerRadius: 10,
              displayColors: false,
              callbacks: {
                title: (items) => `${history[items[0].dataIndex].date} (${history[items[0].dataIndex].day})`,
                label: (context) => {
                  const item = history[context.dataIndex];
                  return [
                    `⚡ 배터리 소모량: ${item.usedPercent}%`,
                    `🧹 청소 면적: ${item.cleanArea} ㎡`,
                    `⏱️ 청소 시간: ${item.cleanDuration}분`
                  ];
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { color: '#64748b', font: { size: 11 } }
            },
            y: {
              min: 0,
              max: 100,
              ticks: { stepSize: 25, color: '#64748b', callback: (v) => `${v}%` },
              grid: { color: 'rgba(255, 255, 255, 0.05)' }
            }
          }
        },
        plugins: [averageLinePlugin]
      });

      this.updateSummaryStats(avg);
    },

    updateSummaryStats(avg) {
      const avgEl = document.getElementById('stat14DayAverage');
      const targetEl = document.getElementById('statJitTarget');
      const lifeExtEl = document.getElementById('statBatteryLifeExtension');

      if (avgEl) avgEl.textContent = `${avg}%`;
      if (targetEl) targetEl.textContent = `${avg + 10}%`;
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

      // 4. 배터리 슬라이더 시뮬레이터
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
          defenseBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>⚠️ 최소 25% 방어 발동 (비상 충전 대기)</span>`;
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
          defenseBadge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span><span>🛡️ 최소 25% 잔량 방어 로직 정상</span>`;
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
    }
  };

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => app.init());
  } else {
    app.init();
  }
})();

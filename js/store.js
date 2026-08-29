/**
 * Smart Dock Dashboard State Store
 * 중앙 상태 관리 모듈
 */

const STORAGE_KEY = 'smart_dock_dashboard_v1';

// 초기 기본 데이터 (최근 14일 배터리 소모량 히스토리)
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

export const store = {
  state: {
    // 로봇청소기 & 도크 연결 상태
    isConnected: true,
    isDocked: true,
    lastSyncTime: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    
    // 배터리 상태
    battery: {
      current: 42,         // 현재 배터리 잔량 (%)
      minDefenseLimit: 25, // 최소 25% 잔량 방어 로직 기준치
      isCharging: false,
      chargeMode: 'standby', // 'standby' | 'jit_charging' | 'immediate_charging' | 'defending'
      estimatedTimeRemaining: 85, // 예상 사용 가능 시간 (분)
      voltage: 15.8,       // V
      temperature: 28.4    // °C
    },

    // 예약 청소 및 JIT 설정
    schedule: {
      isScheduled: true,
      time: '14:00',       // 청소 예정 시간 (HH:mm)
      repeatDaily: true,
      jitTargetPercent: 62, // 계산된 목표 충전량 (EWMA 분석치 + 10%)
      jitChargeStartTime: '12:00', // 계산된 충전 시작 시간
      jitChargeEndTime: '13:00',   // 청소 1시간 전 완료 시간
      calculatedAverage: 52,       // EWMA 분석 소비량
      safetyMargin: 10,           // 안전 마진 10%
      statusMessage: '청소 1시간 전에 AI 예측 패턴(EWMA) 기반 맞춤 충전이 완료됩니다.'
    },

    // 즉시 완충(오버라이드) 모드
    immediateCharge: {
      isActive: false,
      targetPercent: 100
    },

    // 능동형 공기청정기 상태
    airPurifier: {
      isOn: true,
      mode: 'auto',        // 'auto' | 'low' | 'mid' | 'high' | 'turbo'
      speedLevel: 2,       // 1 ~ 4
      pm25: 14,            // ㎍/㎥ (좋음: 0~15, 보통: 16~35, 나쁨: 36~)
      pm10: 28,            // ㎍/㎥
      aqi: 25,             // 공기질 지수
      filterLife: 88       // %
    },

    // 14일 배터리 소비량 히스토리
    history14Days: initial14DaysData,

    // 아두이노 하드웨어 연동 설정
    hardware: {
      endpoint: 'http://192.168.0.50/api',
      baudRate: 115200,
      protocol: 'http', // 'http' | 'ws' | 'serial' | 'mock'
      connected: true
    }
  },

  // 상태 리스너 구독자 목록
  listeners: [],

  // 상태 변경 알림
  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  },

  notify(changedKey = null) {
    this.saveToStorage();
    this.listeners.forEach(listener => listener(this.state, changedKey));
  },

  // 로컬 스토리지 저장 & 불러오기
  saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (e) {
      console.warn('Storage save failed:', e);
    }
  },

  loadFromStorage() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        this.state = { ...this.state, ...parsed };
      }
    } catch (e) {
      console.warn('Storage load failed:', e);
    }
  },

  // 상태 업데이트 헬퍼 메서드들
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

  setSchedule(time, repeatDaily = true) {
    this.state.schedule.time = time;
    this.state.schedule.repeatDaily = repeatDaily;
    this.state.schedule.isScheduled = true;
    this.notify('schedule');
  },

  cancelSchedule() {
    this.state.schedule.isScheduled = false;
    this.notify('schedule');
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

  updateAirQuality(pm25, pm10) {
    this.state.airPurifier.pm25 = pm25;
    this.state.airPurifier.pm10 = pm10;
    this.state.airPurifier.aqi = Math.round((pm25 * 1.5 + pm10 * 0.8) / 2);
    this.notify('airPurifier');
  },

  toggleImmediateCharge() {
    if (this.state.immediateCharge.isActive) {
      // 즉시 충전 끄기 -> 스탠바이 또는 JIT 복귀
      this.state.immediateCharge.isActive = false;
      this.state.battery.chargeMode = 'standby';
      this.state.battery.isCharging = false;
    } else {
      // 즉시 충전 켜기 -> 100%까지 완충 오버라이드
      this.state.immediateCharge.isActive = true;
      this.state.battery.chargeMode = 'immediate_charging';
      this.state.battery.isCharging = true;
    }
    this.notify('immediateCharge');
  }
};

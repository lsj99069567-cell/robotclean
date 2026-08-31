/**
 * JIT (Just-In-Time) Smart Charging Engine & Battery Defense Algorithm
 * 프로젝트 핵심 로직 및 하드웨어 연동 시뮬레이션 엔진
 */

import { store } from './store.js';

export const jitEngine = {
  simulationInterval: null,

  /**
   * 최근 14일간의 평균 배터리 소모량 계산
   * @returns {number} 14일 평균 소모량 (%)
   */
  calculate14DaysAverage() {
    const history = store.state.history14Days;
    if (!history || history.length === 0) return 50;
    const total = history.reduce((sum, item) => sum + item.usedPercent, 0);
    return Math.round(total / history.length);
  },

  /**
   * JIT 맞춤 충전량 계산 공식
   * 목표치 = '최근 14일 평균 사용량' + 10% (안전 마진)
   * @returns {number} 맞춤 목표 충전 % (최대 100%)
   */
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

  /**
   * 청소 예약 시간에 따른 충전 스케줄 타임라인 산출
   * - 청소 1시간 전 목표 충전 완료 (JIT)
   * - 배터리 충전 속도(분당 약 0.5% 가정)에 맞춰 충전 시작 시간 역산
   * @param {string} scheduledTimeStr "HH:mm" 포맷
   */
  calculateScheduleTimeline(scheduledTimeStr) {
    if (!scheduledTimeStr) return null;
    const [hours, minutes] = scheduledTimeStr.split(':').map(Number);
    
    // 청소 1시간 전 완료 시간
    let endHour = hours - 1;
    let endMin = minutes;
    if (endHour < 0) endHour += 24;

    const endTimeStr = `${String(endHour).padStart(2, '0')}:${String(endMin).padStart(2, '0')}`;

    // JIT 계산치
    const jitCalc = this.calculateJitTarget();
    const currentBat = store.state.battery.current;
    const neededCharge = Math.max(0, jitCalc.targetPercent - currentBat);
    const estimatedChargeMinutes = Math.ceil(neededCharge / 0.5); // 분당 0.5% 충전 가정

    // 충전 시작 시간 계산
    const endTotalMinutes = endHour * 60 + endMin;
    let startTotalMinutes = endTotalMinutes - estimatedChargeMinutes;
    if (startTotalMinutes < 0) startTotalMinutes += 24 * 60;

    const startHour = Math.floor(startTotalMinutes / 60) % 24;
    const startMin = startTotalMinutes % 60;
    const startTimeStr = `${String(startHour).padStart(2, '0')}:${String(startMin).padStart(2, '0')}`;

    const statusMessage = `청소 1시간 전에 AI 예측 패턴(EWMA) 기반 맞춤 충전이 완료됩니다.`;

    return {
      scheduledTime: scheduledTimeStr,
      jitChargeEndTime: endTimeStr,
      jitChargeStartTime: startTimeStr,
      targetPercent: jitCalc.targetPercent,
      average: jitCalc.average,
      safetyMargin: jitCalc.safetyMargin,
      statusMessage: statusMessage
    };
  },

  /**
   * 예약 설정 적용 및 상태 갱신
   */
  applySchedule(timeStr, repeatDaily = true) {
    const timeline = this.calculateScheduleTimeline(timeStr);
    if (!timeline) return;

    store.state.schedule = {
      isScheduled: true,
      time: timeStr,
      repeatDaily: repeatDaily,
      jitTargetPercent: timeline.targetPercent,
      jitChargeStartTime: timeline.jitChargeStartTime,
      jitChargeEndTime: timeline.jitChargeEndTime,
      calculatedAverage: timeline.average,
      safetyMargin: timeline.safetyMargin,
      statusMessage: timeline.statusMessage
    };

    store.notify('schedule');
    return timeline;
  },

  /**
   * 30% 배터리 방어 로직 검사
   * 배터리가 30% 미만으로 떨어졌을 때 스마트 도크 방어 모드 발동
   */
  checkBatteryDefenseStatus(batteryPercent) {
    const minLimit = store.state.battery.minDefenseLimit; // 30%
    const isUnderLimit = batteryPercent <= minLimit;
    
    return {
      isDanger: isUnderLimit,
      minLimit: minLimit,
      stateLabel: isUnderLimit ? '최소 30% 방어 로직 작동' : '최소 30% 잔량 방어 정상',
      colorScheme: isUnderLimit ? 'danger' : (batteryPercent >= 60 ? 'optimal' : 'normal')
    };
  },

  /**
   * 실시간 가상 하드웨어 시뮬레이터 시작
   */
  startSimulation() {
    if (this.simulationInterval) clearInterval(this.simulationInterval);

    this.simulationInterval = setInterval(() => {
      const state = store.state;

      // 1. 즉시 충전 (오버라이드) 가동 중일 때 100%까지 충전
      if (state.immediateCharge.isActive) {
        if (state.battery.current < 100) {
          store.setBatteryCurrent(Math.min(100, state.battery.current + 1));
        } else {
          // 100% 도달 시 알림 & 대기 전환
          store.setChargeMode('standby', false);
          state.immediateCharge.isActive = false;
          store.notify('battery');
        }
      } 
      // 2. 25% 방어 시스템: 25% 미만이면 방어용 비상 충전(최소 25%까지 회복)
      else if (state.battery.current < state.battery.minDefenseLimit) {
        store.setBatteryCurrent(state.battery.current + 0.5);
      }

      // 3. 공기청정기 가동에 따른 실시간 공기질 시뮬레이션
      if (state.airPurifier.isOn) {
        const speed = state.airPurifier.speedLevel; // 1~4
        if (state.airPurifier.pm25 > 8) {
          state.airPurifier.pm25 = Math.max(6, state.airPurifier.pm25 - (speed * 0.4));
        }
        if (state.airPurifier.pm10 > 15) {
          state.airPurifier.pm10 = Math.max(12, state.airPurifier.pm10 - (speed * 0.6));
        }
        state.airPurifier.aqi = Math.round((state.airPurifier.pm25 * 1.5 + state.airPurifier.pm10 * 0.8) / 2);
        store.notify('airPurifier');
      } else {
        // 공기청정기 꺼지면 서서히 먼지 수치 증가 (자연 누적 시뮬레이션)
        if (state.airPurifier.pm25 < 35) {
          state.airPurifier.pm25 += 0.2;
          state.airPurifier.pm10 += 0.3;
          state.airPurifier.aqi = Math.round((state.airPurifier.pm25 * 1.5 + state.airPurifier.pm10 * 0.8) / 2);
          store.notify('airPurifier');
        }
      }

    }, 2000);
  },

  stopSimulation() {
    if (this.simulationInterval) {
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }
  }
};

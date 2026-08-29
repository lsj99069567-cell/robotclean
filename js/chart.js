/**
 * 14 Days Battery Consumption Analytics Chart
 * Chart.js 기반 인터랙티브 소비량 분석 차트 모듈
 */

import { store } from './store.js';
import { jitEngine } from './jit-engine.js';

let chartInstance = null;

export const analyticsChart = {
  /**
   * 차트 초기화
   * @param {string} canvasId 캔버스 엘리먼트 ID
   */
  init(canvasId = 'usageChartCanvas') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const history = store.state.history14Days;
    const avg = jitEngine.calculate14DaysAverage();

    const labels = history.map(item => item.date);
    const dataValues = history.map(item => item.usedPercent);

    // 그라디언트 바 색상 생성
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, 'rgba(56, 189, 248, 0.85)');   // Sky 400
    gradient.addColorStop(1, 'rgba(14, 165, 233, 0.2)');   // Sky 600

    const hoverGradient = ctx.createLinearGradient(0, 0, 0, 240);
    hoverGradient.addColorStop(0, 'rgba(52, 211, 153, 0.95)'); // Emerald 400
    hoverGradient.addColorStop(1, 'rgba(16, 185, 129, 0.4)');

    // 평균 기준선 플러그인
    const averageLinePlugin = {
      id: 'averageLine',
      afterDatasetsDraw(chart) {
        const { ctx, chartArea: { left, right }, scales: { y } } = chart;
        const yPos = y.getPixelForValue(avg);

        ctx.save();
        ctx.strokeStyle = '#f59e0b'; // Amber 500
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        
        ctx.beginPath();
        ctx.moveTo(left, yPos);
        ctx.lineTo(right, yPos);
        ctx.stroke();

        // 텍스트 라벨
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
          hoverBackgroundColor: hoverGradient,
          borderColor: 'rgba(56, 189, 248, 0.6)',
          borderWidth: 1,
          borderRadius: 8,
          borderSkipped: false,
          barPercentage: 0.65,
          categoryPercentage: 0.8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: { top: 18, bottom: 5, left: 0, right: 0 }
        },
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            titleColor: '#e2e8f0',
            titleFont: { size: 13, weight: 'bold', family: 'Pretendard' },
            bodyColor: '#94a3b8',
            bodyFont: { size: 12, family: 'Pretendard' },
            borderColor: 'rgba(255, 255, 255, 0.1)',
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            displayColors: false,
            callbacks: {
              title: function(tooltipItems) {
                const index = tooltipItems[0].dataIndex;
                const item = history[index];
                return `${item.date} (${item.day})`;
              },
              label: function(context) {
                const index = context.dataIndex;
                const item = history[index];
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
            ticks: {
              color: '#64748b',
              font: { size: 11, family: 'Pretendard' },
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: 7
            },
            border: { display: false }
          },
          y: {
            min: 0,
            max: 100,
            ticks: {
              stepSize: 25,
              color: '#64748b',
              font: { size: 11, family: 'Pretendard' },
              callback: (value) => `${value}%`
            },
            grid: {
              color: 'rgba(255, 255, 255, 0.05)',
              drawBorder: false
            },
            border: { display: false }
          }
        }
      },
      plugins: [averageLinePlugin]
    });

    this.updateSummaryStats(avg);
  },

  /**
   * 차트 하단 요약 통계 텍스트 업데이트
   */
  updateSummaryStats(avg) {
    const avgEl = document.getElementById('stat14DayAverage');
    const targetEl = document.getElementById('statJitTarget');
    const lifeExtEl = document.getElementById('statBatteryLifeExtension');

    if (avgEl) avgEl.textContent = `${avg}%`;
    if (targetEl) targetEl.textContent = `${avg + 10}%`;
    if (lifeExtEl) lifeExtEl.textContent = `+38% (약 1.8년 연장)`;
  },

  /**
   * 데이터 갱신
   */
  refresh() {
    if (chartInstance) {
      const history = store.state.history14Days;
      const avg = jitEngine.calculate14DaysAverage();
      
      chartInstance.data.labels = history.map(item => item.date);
      chartInstance.data.datasets[0].data = history.map(item => item.usedPercent);
      chartInstance.update();

      this.updateSummaryStats(avg);
    }
  }
};

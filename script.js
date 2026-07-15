document.addEventListener('DOMContentLoaded', () => {

  // ==========================================================================
  // 1. INTERACTIVE MOUSE GLOW BACKGROUND
  // ==========================================================================
  const cursorGlow = document.getElementById('stopwatch-cursor-glow');
  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let currentX = mouseX;
  let currentY = mouseY;

  if (cursorGlow) {
    window.addEventListener('mousemove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    });

    const updateGlowPosition = () => {
      const dx = mouseX - currentX;
      const dy = mouseY - currentY;
      currentX += dx * 0.1;
      currentY += dy * 0.1;
      cursorGlow.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) translate(-50%, -50%)`;
      requestAnimationFrame(updateGlowPosition);
    };
    updateGlowPosition();
  }

  // ==========================================================================
  // 2. STOPWATCH TIMER CORE STATE
  // ==========================================================================
  let isRunning = false;
  let startTime = 0;
  let totalElapsed = 0; // Cumulative time across multiple starts/pauses
  let animationFrameId = null;
  
  // Lap variables
  let laps = [];
  let lastLapTime = 0;

  // DOM Elements
  const appCard = document.getElementById('app-card');
  const ringFill = document.getElementById('timer-ring-fill');
  
  const minDisplay = document.getElementById('display-minutes');
  const secDisplay = document.getElementById('display-seconds');
  const csDisplay = document.getElementById('display-centiseconds');
  
  const statusBadge = document.getElementById('status-badge');
  const statusText = document.getElementById('status-text');
  
  const startPauseBtn = document.getElementById('btn-start-pause');
  const startPauseTxt = document.getElementById('txt-start-pause');
  const startIcon = document.getElementById('svg-start-icon');
  
  const lapResetBtn = document.getElementById('btn-lap-reset');
  const lapResetTxt = document.getElementById('txt-lap-reset');
  const lapIcon = document.getElementById('svg-lap-icon');
  
  const lapsPanel = document.getElementById('laps-panel');
  const lapsListBody = document.getElementById('laps-list-body');
  const exportCsvBtn = document.getElementById('btn-export-csv');

  // Ring Circumference = 2 * PI * r = 2 * 3.14159 * 135 = 848.23
  const RING_CIRCUMFERENCE = 848.23;

  // ==========================================================================
  // 3. UTILITY METHODS (FORMATTING & PERSISTENCE)
  // ==========================================================================
  
  // Formats time in milliseconds to MM:SS.CC structure
  const formatTime = (totalMs) => {
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const centiseconds = Math.floor((totalMs % 1000) / 10);

    return {
      minutes: String(minutes).padStart(2, '0'),
      seconds: String(seconds).padStart(2, '0'),
      centiseconds: `.${String(centiseconds).padStart(2, '0')}`
    };
  };

  // Helper to format string readout
  const formatTimeStr = (totalMs) => {
    const { minutes, seconds, centiseconds } = formatTime(totalMs);
    return `${minutes}:${seconds}${centiseconds}`;
  };

  // Load stopwatch state from localStorage (persistence recovery)
  const loadSavedState = () => {
    const savedTotal = localStorage.getItem('stopwatch_total_elapsed');
    const savedLaps = localStorage.getItem('stopwatch_laps');
    const savedLastLap = localStorage.getItem('stopwatch_last_lap_time');
    const savedIsRunning = localStorage.getItem('stopwatch_is_running');
    const savedSystemTime = localStorage.getItem('stopwatch_system_time');
    
    let shouldResume = false;

    if (savedTotal) {
      totalElapsed = parseInt(savedTotal, 10) || 0;
      
      if (savedIsRunning === 'true' && savedSystemTime) {
        const elapsedSinceUnload = Date.now() - (parseInt(savedSystemTime, 10) || Date.now());
        totalElapsed += elapsedSinceUnload;
        shouldResume = true;
      }
      
      updateDisplay(totalElapsed);
      
      // Update dial ring position matching loaded elapsed seconds
      updateDial(totalElapsed);
    }
    
    if (savedLaps) {
      try {
        laps = JSON.parse(savedLaps) || [];
        lastLapTime = savedLastLap ? (parseInt(savedLastLap, 10) || 0) : 0;
        
        // If resuming, adjust last lap time to keep lap split calculations accurate
        if (shouldResume && savedSystemTime) {
          const elapsedSinceUnload = Date.now() - (parseInt(savedSystemTime, 10) || Date.now());
          lastLapTime += elapsedSinceUnload;
        }
        
        if (laps.length > 0) {
          lapsPanel.style.display = 'block';
          rebuildLapsTable();
          
          // Show Reset button text as active since we have saved content
          lapResetBtn.disabled = false;
          setLapResetButtonState('reset');
        }
      } catch (e) {
        console.error("Failed to parse saved laps state:", e);
        laps = [];
        lastLapTime = 0;
        clearStorage();
      }
    }

    if (shouldResume) {
      startTimer();
    }
  };

  // Save current state to localStorage
  const saveStateToStorage = () => {
    const currentTimerVal = isRunning ? totalElapsed + (performance.now() - startTime) : totalElapsed;
    localStorage.setItem('stopwatch_total_elapsed', currentTimerVal);
    localStorage.setItem('stopwatch_laps', JSON.stringify(laps));
    localStorage.setItem('stopwatch_last_lap_time', lastLapTime);
    localStorage.setItem('stopwatch_is_running', isRunning ? 'true' : 'false');
    localStorage.setItem('stopwatch_system_time', Date.now().toString());
  };

  // Clear local storage
  const clearStorage = () => {
    localStorage.removeItem('stopwatch_total_elapsed');
    localStorage.removeItem('stopwatch_laps');
    localStorage.removeItem('stopwatch_last_lap_time');
    localStorage.removeItem('stopwatch_is_running');
    localStorage.removeItem('stopwatch_system_time');
  };

  // ==========================================================================
  // 4. TIMER TICK LOOP (REQUESTANIMATIONFRAME)
  // ==========================================================================
  
  // Core rendering updates
  const updateDisplay = (ms) => {
    const timeObj = formatTime(ms);
    minDisplay.textContent = timeObj.minutes;
    secDisplay.textContent = timeObj.seconds;
    csDisplay.textContent = timeObj.centiseconds;
  };

  // Update SVG dial fill stroke based on current elapsed minute progress
  const updateDial = (ms) => {
    const elapsedSeconds = ms / 1000;
    // Calculate fraction of a 60-second rotation
    const fraction = (elapsedSeconds % 60) / 60;
    
    // Decrease offset to grow fill progress clockwise
    const offset = RING_CIRCUMFERENCE * (1 - fraction);
    ringFill.style.strokeDashoffset = offset;
  };

  // Timing tick frame callback
  const tick = () => {
    const currentTime = performance.now();
    const currentDelta = currentTime - startTime;
    const accumulatedTime = totalElapsed + currentDelta;

    updateDisplay(accumulatedTime);
    updateDial(accumulatedTime);

    animationFrameId = requestAnimationFrame(tick);
  };

  // ==========================================================================
  // 5. STOPWATCH CONTROL ACTIONS
  // ==========================================================================

  // Toggle button appearance (Lap vs Reset)
  const setLapResetButtonState = (state) => {
    if (state === 'lap') {
      lapResetTxt.textContent = 'Lap';
      lapResetBtn.classList.remove('reset-active');
      // SVG Lap Icon
      lapIcon.innerHTML = `
        <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/>
        <polyline points="12 6 12 12 16 14"/>
      `;
    } else {
      lapResetTxt.textContent = 'Reset';
      lapResetBtn.classList.add('reset-active');
      // SVG Reset (Trash / Arrow rotate) Icon
      lapIcon.innerHTML = `
        <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
      `;
    }
  };

  // Start Timing
  const startTimer = () => {
    isRunning = true;
    startTime = performance.now();
    
    appCard.classList.remove('paused');
    appCard.classList.add('running');
    statusText.textContent = 'Running';

    // Start requestAnimationFrame ticker
    animationFrameId = requestAnimationFrame(tick);

    // Update buttons
    startPauseTxt.textContent = 'Pause';
    // Pause SVG Icon
    startIcon.innerHTML = `
      <rect x="6" y="4" width="4" height="16" />
      <rect x="14" y="4" width="4" height="16" />
    `;

    lapResetBtn.disabled = false;
    setLapResetButtonState('lap');
  };

  // Pause Timing
  const pauseTimer = () => {
    isRunning = false;
    
    // Accumulate the current run delta into total elapsed
    const delta = performance.now() - startTime;
    totalElapsed += delta;

    appCard.classList.remove('running');
    appCard.classList.add('paused');
    statusText.textContent = 'Paused';

    // Cancel animation frame ticks
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }

    // Update buttons
    startPauseTxt.textContent = 'Resume';
    // Play SVG Icon
    startIcon.innerHTML = `
      <polygon points="5 3 19 12 5 21 5 3" />
    `;

    setLapResetButtonState('reset');
    
    // Save state to local storage
    saveStateToStorage();
  };

  // Reset Timer to zero
  const resetTimer = () => {
    isRunning = false;
    totalElapsed = 0;
    startTime = 0;
    
    // Reset Lap arrays
    laps = [];
    lastLapTime = 0;

    appCard.classList.remove('running', 'paused');
    statusText.textContent = 'Ready';

    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }

    // Clear display details
    updateDisplay(0);
    ringFill.style.strokeDashoffset = RING_CIRCUMFERENCE; // Reset dial track

    // Reset buttons
    startPauseTxt.textContent = 'Start';
    startIcon.innerHTML = `
      <polygon points="5 3 19 12 5 21 5 3" />
    `;

    lapResetBtn.disabled = true;
    setLapResetButtonState('lap');

    // Hide log panel and wipe rows
    lapsPanel.style.display = 'none';
    lapsListBody.innerHTML = '';
    
    // Clear storage cache
    clearStorage();
  };

  // Handle Lap Recording
  const recordLap = () => {
    const currentTimerVal = isRunning ? totalElapsed + (performance.now() - startTime) : totalElapsed;
    const splitVal = currentTimerVal - lastLapTime;
    
    const lapIndex = laps.length + 1;
    const lapObject = {
      index: lapIndex,
      split: splitVal,
      cumulative: currentTimerVal
    };

    laps.unshift(lapObject); // Prepend lap to show newest on top
    lastLapTime = currentTimerVal;

    // Show log panel container
    lapsPanel.style.display = 'block';

    rebuildLapsTable();
    saveStateToStorage();
  };

  // ==========================================================================
  // 6. LAP LIST ANALYTICS (HIGHLIGHT HIGHEST/LOWEST)
  // ==========================================================================
  const rebuildLapsTable = () => {
    lapsListBody.innerHTML = '';

    // Calculate best and worst lap indices
    let bestLapIndex = -1;
    let worstLapIndex = -1;

    // We only identify best/worst if there are at least two laps to compare
    if (laps.length >= 2) {
      let minSplit = Infinity;
      let maxSplit = -Infinity;

      laps.forEach(lap => {
        if (lap.split < minSplit) {
          minSplit = lap.split;
          bestLapIndex = lap.index;
        }
        if (lap.split > maxSplit) {
          maxSplit = lap.split;
          worstLapIndex = lap.index;
        }
      });
    }

    // Generate table row elements
    laps.forEach(lap => {
      const row = document.createElement('tr');
      
      // Check highlights
      if (lap.index === bestLapIndex) {
        row.classList.add('lap-best');
      } else if (lap.index === worstLapIndex) {
        row.classList.add('lap-worst');
      }

      row.innerHTML = `
        <td style="font-weight: 700; color: #ffffff;">#${String(lap.index).padStart(2, '0')}</td>
        <td>${formatTimeStr(lap.split)}</td>
        <td style="color: var(--accent-muted);">${formatTimeStr(lap.cumulative)}</td>
      `;

      lapsListBody.appendChild(row);
    });
  };

  // ==========================================================================
  // 7. EXPORT DATA (CSV CREATION)
  // ==========================================================================
  const exportLapsToCsv = () => {
    if (laps.length === 0) return;

    let csvRows = [];
    csvRows.push('Lap Number,Split Time (Interval),Cumulative Time (Overall)');

    // Reverse list back to chronologic order (Lap 1 first)
    const chronologicalLaps = [...laps].reverse();

    chronologicalLaps.forEach(lap => {
      const splitStr = formatTimeStr(lap.split);
      const cumulativeStr = formatTimeStr(lap.cumulative);
      csvRows.push(`Lap ${lap.index},${splitStr},${cumulativeStr}`);
    });

    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', url);
    downloadAnchor.setAttribute('download', `cyber_chrono_laps_${Date.now()}.csv`);
    document.body.appendChild(downloadAnchor);
    
    downloadAnchor.click();
    document.body.removeChild(downloadAnchor);
    URL.revokeObjectURL(url);
  };

  // ==========================================================================
  // 8. EVENT INTERACTION MOUNTING
  // ==========================================================================
  
  // Start/Pause Button dispatch
  startPauseBtn.addEventListener('click', () => {
    if (!isRunning) {
      startTimer();
    } else {
      pauseTimer();
    }
  });

  // Lap/Reset Button dispatch
  lapResetBtn.addEventListener('click', () => {
    if (isRunning) {
      recordLap();
    } else {
      resetTimer();
    }
  });

  // Export CSV Button dispatch
  exportCsvBtn.addEventListener('click', exportLapsToCsv);

  // Save state before unloading the page (e.g. reload or close tab)
  window.addEventListener('beforeunload', () => {
    saveStateToStorage();
  });

  // Initialize from cache if persistent data exists
  loadSavedState();
});

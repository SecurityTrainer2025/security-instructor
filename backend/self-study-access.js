const MASTERY_SCORE = 80;

function canAccessScreen(screens, screenId, scores = {}) {
  const position = screens.findIndex(screen => screen.id === screenId);
  if (position < 0) return false;

  for (let index = position - 1; index >= 0; index -= 1) {
    const previous = screens[index];
    if (previous.assessmentRequired !== false && previous.questions?.length) {
      return Number(scores[previous.id]?.score || 0) >= MASTERY_SCORE;
    }
  }

  return true;
}

module.exports = { canAccessScreen };

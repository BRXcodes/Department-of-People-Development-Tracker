// Public API of the Gauntlet engine. Pure logic: no React, no network.
export { CONFIG, evaluate, emptyPlan, serviceMinutes } from './engine.js'
export {
  unassign, moveJob, nudgeJob, findJob, assignedJobIds, unassignedJobs, issues, canLockIn, insertionDeltas, cheapestSlot,
} from './plan.js'
export { solveScenario, solveExact, canSolveExactly, EXACT_MAX_JOBS, DEFAULT_ITERS } from './solve.js'
export { daily, practice, lesson, makeDay, LESSON_TITLES, DAY_WINDOWS, DAY_WINDOW_MIX, SCENARIO_VERSION } from './generate.js'
export { freezePlan, startCurveball, scoreCurveball } from './curveball.js'
export { coach, lessonTip, jobLabels } from './coach.js'
export { scorePlan, scoreDaily, headline, starsFor, STAR_LIMITS, WEEK_PAD, mountainDate, weekStart, weeklyScore } from './score.js'
export { timeLabel, windowLabel, jobWindowLabel } from './format.js'
export {
  CITIES, CITY_COORDS, DRIVE_TIMES, DUMP_SITES, DUMP_CITY, DUMP_ESTIMATED, SHOP_CITY, SIZE_TABLE, driveMinutes, missingPairs, MATRIX, CITY_COUNT,
} from './data.js'

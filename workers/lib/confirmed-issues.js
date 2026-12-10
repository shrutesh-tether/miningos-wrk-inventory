'use strict'

const {
  WORK_ORDER_CONFIRMED_ISSUES,
  WORK_ORDER_CONFIRMED_ISSUE_NEEDS_REMARKS,
  WORK_ORDER_REMARKS_COMMENT_KIND,
  ERRORS
} = require('./constants')

const CONFIRMED_ISSUE_KEYS = new Set(
  WORK_ORDER_CONFIRMED_ISSUES.flatMap(parent => parent.subs.map(sub => sub.key))
)

const sameValue = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

// Shape check run on every write that carries the field. Parent keys are
// headers, not selectable, so they are rejected like unknown keys.
function validateConfirmedIssues (value) {
  if (value === undefined) return
  if (!Array.isArray(value)) throw new Error(ERRORS.WO_CONFIRMED_ISSUES_INVALID)
  const seen = new Set()
  for (const key of value) {
    if (!CONFIRMED_ISSUE_KEYS.has(key) || seen.has(key)) {
      throw new Error(ERRORS.WO_CONFIRMED_ISSUES_INVALID)
    }
    seen.add(key)
  }
}

// Preconditions for closing a repair WO, run on the WO as it will be after
// the write. comments are the WO's stored comments.
function assertRepairCloseAllowed (info, comments) {
  if (typeof info.issue !== 'string' || !info.issue.trim()) {
    throw new Error(ERRORS.WO_CLOSE_ISSUE_REQUIRED)
  }
  if (!Array.isArray(info.confirmedIssues) || info.confirmedIssues.length === 0) {
    throw new Error(ERRORS.WO_CLOSE_CONFIRMED_ISSUES_REQUIRED)
  }
  if (
    info.confirmedIssues.includes(WORK_ORDER_CONFIRMED_ISSUE_NEEDS_REMARKS) &&
    !(comments || []).some(c => c?.kind === WORK_ORDER_REMARKS_COMMENT_KIND)
  ) {
    throw new Error(ERRORS.WO_CLOSE_REMARKS_REQUIRED)
  }
}

// True when an update sets confirmedIssues and leaves everything else as it
// is. Other info fields may be resent, as a form save does, but only with
// their stored values.
function isConfirmedIssuesOnlyUpdate (data, current) {
  if (data.opts || data.tags || data.code || data.comment || data.forceOverwrite) return false
  const info = data.info || {}
  if (info.confirmedIssues === undefined) return false
  return Object.keys(info).every(k =>
    k === 'confirmedIssues' || sameValue(info[k], current.info?.[k])
  )
}

module.exports = {
  CONFIRMED_ISSUE_KEYS,
  validateConfirmedIssues,
  assertRepairCloseAllowed,
  isConfirmedIssuesOnlyUpdate
}

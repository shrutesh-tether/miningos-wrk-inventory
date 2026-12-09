'use strict'

const INVENTORY_TYPES = {
  MINER_PART: 'miner_part',
  CONTAINER_PART: 'container_part',
  OTHERS: 'others'
}

const MINER_PART_TYPES = {
  PSU: { name: 'psu', prefix: 'PS' },
  HASHBOARD: { name: 'hashboard', prefix: 'HB' },
  CONTROLLER: { name: 'controller', prefix: 'CB' }
}

const CONTAINER_PART_TYPES = {
  DRY_COOLER: 'drycooler'
}

const WORK_ORDER_THING_TYPE = 'work_order'

const WORK_ORDER_TYPES = {
  REGISTER: 1,
  MOVE: 2,
  MICROBT_MINER: 3,
  MICROBT_NON_MINER: 4,
  HBM: 5
}

const WORK_ORDER_REPAIR_TYPES = [
  WORK_ORDER_TYPES.MICROBT_MINER,
  WORK_ORDER_TYPES.MICROBT_NON_MINER,
  WORK_ORDER_TYPES.HBM
]

const WORK_ORDER_HBM_DEVICE_TYPES = ['psu', 'hashboard', 'controller']

const WORK_ORDER_STATUSES = {
  OPEN: 'open',
  IN_PROGRESS: 'in_progress',
  CLOSED: 'closed',
  CANCELLED: 'cancelled'
}

const WORK_ORDER_TERMINAL_STATUSES = new Set([
  WORK_ORDER_STATUSES.CLOSED,
  WORK_ORDER_STATUSES.CANCELLED
])

const WORK_ORDER_VALID_TRANSITIONS = {
  [WORK_ORDER_STATUSES.OPEN]: new Set([
    WORK_ORDER_STATUSES.IN_PROGRESS,
    WORK_ORDER_STATUSES.CLOSED,
    WORK_ORDER_STATUSES.CANCELLED
  ]),
  [WORK_ORDER_STATUSES.IN_PROGRESS]: new Set([
    WORK_ORDER_STATUSES.CLOSED,
    WORK_ORDER_STATUSES.CANCELLED
  ]),
  [WORK_ORDER_STATUSES.CLOSED]: new Set([
    WORK_ORDER_STATUSES.OPEN
  ])
}

const WORK_ORDER_DEFAULT_PREFIX = 'IVI'

const WORK_ORDER_COMMENT_KINDS = new Set(['note'])

const WORK_ORDER_VALID_DEVICE_TYPES = ['miner', 'psu', 'hashboard', 'controller']

const WORK_ORDER_LOCK_FIELDS = ['locked', 'lockedBy', 'lockedAt']

const MINER_LOCATIONS = ['workshop.warehouse', 'workshop.lab', 'site.warehouse', 'site.lab', 'site.container', 'miner.room', 'vendor', 'acme.container', 'scrapped', 'disposed', 'unknown']

const HBM_TANK_TYPES = ['canaan', 'whatsminer']

const HBM_VENDOR_EXEMPT_PART_TYPES = [MINER_PART_TYPES.PSU.name]

const PART_STATUSES = {
  IN_OPERATION: 'in_operation',
  FAULTY: 'faulty'
}

const ERRORS = {
  PART_POS_REQUIRED: 'ERR_PART_POS_REQUIRED',
  PART_POS_INVALID: 'ERR_PART_POS_INVALID',
  PART_POS_NOT_ALLOWED: 'ERR_PART_POS_NOT_ALLOWED',
  PART_POS_OCCUPIED: 'ERR_PART_POS_OCCUPIED',
  PART_TANK_VENDOR_MISMATCH: 'ERR_PART_TANK_VENDOR_MISMATCH',
  WO_CLOSE_ISSUE_REQUIRED: 'ERR_WO_CLOSE_ISSUE_REQUIRED',
  WO_CLOSE_CONFIRMED_ISSUES_REQUIRED: 'ERR_WO_CLOSE_CONFIRMED_ISSUES_REQUIRED',
  WO_CLOSE_REMARKS_REQUIRED: 'ERR_WO_CLOSE_REMARKS_REQUIRED',
  WO_LOCKED: 'ERR_WO_LOCKED'
}

const MAC_ADDRESS_RX = /^[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}$/

const MAC_MULTICAST_BIT = 0x01

const SPARE_PART_INITIAL_LOCATION = 'site.warehouse'

const WORK_ORDER_FILE_MAX_BYTES_DEFAULT = 50 * 1024 * 1024
// Largest file storeFile accepts in one call, and the largest file loadFile
// returns without a range. Bigger files go through chunk mode.
const WORK_ORDER_FILE_SINGLE_MAX_BYTES_DEFAULT = 10 * 1024 * 1024
// Largest chunk storeFile accepts and largest range loadFile returns.
const WORK_ORDER_FILE_CHUNK_MAX_BYTES = 8 * 1024 * 1024
const WORK_ORDER_FILE_UPLOAD_TTL_MS_DEFAULT = 15 * 60 * 1000
const WORK_ORDER_FILE_UPLOAD_SWEEP_ITV_MS_DEFAULT = 60 * 1000
const WORK_ORDER_FILE_MIME_ALLOWLIST_DEFAULT = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'image/heic', 'image/heif',
  'application/pdf', 'text/plain', 'text/csv', 'application/json',
  'application/zip', 'application/x-zip-compressed',
  'application/vnd.rar', 'application/x-rar-compressed',
  'application/octet-stream'
]
// Declared MIME -> the archive its content must be. null accepts any known
// archive, since browsers often send application/octet-stream for .rar.
const WORK_ORDER_FILE_ARCHIVE_MIMES = {
  'application/zip': 'application/zip',
  'application/x-zip-compressed': 'application/zip',
  'application/vnd.rar': 'application/vnd.rar',
  'application/x-rar-compressed': 'application/vnd.rar',
  'application/octet-stream': null
}
const WORK_ORDER_FILE_ARCHIVE_SIGNATURES = [
  { mime: 'application/zip', bytes: [0x50, 0x4b, 0x03, 0x04] },
  { mime: 'application/zip', bytes: [0x50, 0x4b, 0x05, 0x06] },
  { mime: 'application/vnd.rar', bytes: [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00] },
  { mime: 'application/vnd.rar', bytes: [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00] }
]
const FILE_RPC_METHODS = ['storeFile', 'loadFile', 'removeFile']

const FILE_TYPES = { WORK_ORDER: 'work_order' }

const WORK_ORDER_COUNTERS_DB = 'wo_counters'
const WORK_ORDER_BLOBS_CORE = 'wo_blobs'
const WORK_ORDER_UPLOADS_DB = 'wo_uploads'
const WORK_ORDER_COUNTER_KEY_PREFIX = 'wo:counter:'
const WORK_ORDER_COUNTER_CAS_MAX_ATTEMPTS = 32

module.exports = {
  INVENTORY_TYPES,
  MINER_PART_TYPES,
  CONTAINER_PART_TYPES,
  WORK_ORDER_THING_TYPE,
  WORK_ORDER_TYPES,
  WORK_ORDER_REPAIR_TYPES,
  WORK_ORDER_HBM_DEVICE_TYPES,
  WORK_ORDER_STATUSES,
  WORK_ORDER_TERMINAL_STATUSES,
  WORK_ORDER_VALID_TRANSITIONS,
  WORK_ORDER_DEFAULT_PREFIX,
  WORK_ORDER_COMMENT_KINDS,
  WORK_ORDER_FILE_MAX_BYTES_DEFAULT,
  WORK_ORDER_FILE_SINGLE_MAX_BYTES_DEFAULT,
  WORK_ORDER_FILE_CHUNK_MAX_BYTES,
  WORK_ORDER_FILE_UPLOAD_TTL_MS_DEFAULT,
  WORK_ORDER_FILE_UPLOAD_SWEEP_ITV_MS_DEFAULT,
  WORK_ORDER_FILE_MIME_ALLOWLIST_DEFAULT,
  WORK_ORDER_FILE_ARCHIVE_MIMES,
  WORK_ORDER_FILE_ARCHIVE_SIGNATURES,
  FILE_RPC_METHODS,
  FILE_TYPES,
  WORK_ORDER_COUNTERS_DB,
  WORK_ORDER_BLOBS_CORE,
  WORK_ORDER_UPLOADS_DB,
  WORK_ORDER_COUNTER_KEY_PREFIX,
  WORK_ORDER_COUNTER_CAS_MAX_ATTEMPTS,
  WORK_ORDER_VALID_DEVICE_TYPES,
  WORK_ORDER_LOCK_FIELDS,
  SPARE_PART_INITIAL_LOCATION,
  MINER_LOCATIONS,
  HBM_TANK_TYPES,
  HBM_VENDOR_EXEMPT_PART_TYPES,
  PART_STATUSES,
  ERRORS,
  MAC_ADDRESS_RX,
  MAC_MULTICAST_BIT
}

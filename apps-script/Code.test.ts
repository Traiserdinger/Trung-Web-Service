// @vitest-environment node
// Chạy Code.gs trong vm của Node với các dịch vụ Google giả lập.
// Vé và phong bì được tạo bằng chính worker/shared/hmac.ts để chắc chắn hai bên tương thích.
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { beforeEach, describe, expect, it } from 'vitest'
import { makeFileTicket, makeTicket, signEnvelope, verifyEnvelope } from '../worker/shared/hmac.ts'

const SECRET = 'test-shared-secret'
const CODE = 'P3D-261120-AAAA'

interface Fetched {
  url: string
  options: { method?: string; contentType?: string; payload: string; muteHttpExceptions?: boolean }
}

interface Fake {
  folders: Map<string, string[]> // tên thư mục → tên các file
  fetches: Fetched[]
  mails: { to: string; subject: string; text: string; html?: string }[]
  driveFails: boolean
  fetchFails: boolean
  props: Record<string, string>
  ctx: Record<string, unknown> & { doPost(e: unknown): string; doGet(): string }
}

function load(): Fake {
  const f = {
    folders: new Map<string, string[]>(),
    fetches: [],
    mails: [],
    driveFails: false,
    fetchFails: false,
    props: { DRIVE_FOLDER_ID: 'ROOT', OWNER_EMAIL: 'o@x', SHARED_SECRET: SECRET, WORKER_URL: 'https://w.example' },
  } as unknown as Fake
  const folderObj = (n: string) => ({
    getUrl: () => `https://drive/${n}`,
    getFilesByName: (name: string) => ({
      hasNext: () => f.folders.get(n)!.includes(name),
      next: () => ({ getUrl: () => `https://drive/${n}/${name}` }),
    }),
    // createFile trả về file vừa tạo, giống DriveApp thật

    createFile: (blob: { name: string }) => {
      f.folders.get(n)!.push(blob.name)
      return { getUrl: () => `https://drive/${n}/${blob.name}` }
    },
  })
  const ctx: Record<string, unknown> = {
    console: { error: () => {}, log: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => f.props[k] ?? null }) },
    DriveApp: {
      getFolderById: () => ({
        getFoldersByName: (n: string) => ({
          hasNext: () => f.folders.has(n),
          next: () => folderObj(n),
        }),
        createFolder: (n: string) => {
          if (f.driveFails) throw new Error('drive down')
          f.folders.set(n, [])
          return folderObj(n)
        },
      }),
    },
    Utilities: {
      base64Decode: (s: string) => Buffer.from(s, 'base64'),
      newBlob: (_b: unknown, t: string, name: string) => ({ name, type: t }),
      Charset: { UTF_8: 'UTF_8' },
      // Giống Apps Script: trả mảng byte có dấu (-128..127). Không truyền charset thì Apps Script
      // không mã hoá chuỗi theo UTF-8 (chữ có dấu ra chữ ký khác Worker) — giả lập bằng latin1.
      computeHmacSha256Signature: (value: string, key: string, charset?: string) =>
        Array.from(
          createHmac('sha256', Buffer.from(key, charset === 'UTF_8' ? 'utf8' : 'latin1'))
            .update(Buffer.from(value, charset === 'UTF_8' ? 'utf8' : 'latin1'))
            .digest(),
          (b) => (b > 127 ? b - 256 : b),
        ),
    },
    UrlFetchApp: {
      fetch: (url: string, options: Fetched['options']) => {
        f.fetches.push({ url, options })
        if (f.fetchFails) throw new Error('worker down')
        return {}
      },
    },
    MailApp: {
      // Hỗ trợ cả 2 chữ ký của Apps Script: (to, subject, text) và ({ to, subject, body, htmlBody })
      sendEmail: (
        toOrOpts: string | { to: string; subject: string; body: string; htmlBody?: string },
        subject?: string,
        text?: string,
      ) => {
        if (typeof toOrOpts === 'string') {
          f.mails.push({ to: toOrOpts, subject: subject!, text: text! })
        } else {
          f.mails.push({
            to: toOrOpts.to,
            subject: toOrOpts.subject,
            text: toOrOpts.body,
            ...(toOrOpts.htmlBody !== undefined ? { html: toOrOpts.htmlBody } : {}),
          })
        }
      },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s: string) => ({ setMimeType: () => s }) },
  }
  vm.createContext(ctx)
  vm.runInContext(readFileSync(resolve(process.cwd(), 'apps-script/Code.gs'), 'utf8'), ctx)
  f.ctx = ctx as Fake['ctx']
  return f
}

let f: Fake
const post = (p: unknown) => JSON.parse(f.ctx.doPost({ postData: { contents: JSON.stringify(p) } }))

const upload = async (over: Record<string, unknown> = {}) => ({
  orderCode: CODE,
  uploadTicket: await makeTicket(SECRET, CODE, 3),
  fileName: 'a.stl',
  fileSize: 3,
  fileBase64: 'AQID',
  ...over,
})

beforeEach(() => {
  f = load()
})

describe('Apps Script upload', () => {
  it('valid ticket → 1 folder, callback to WORKER_URL/api/internal/file with a verifiable envelope', async () => {
    expect(post(await upload())).toEqual({ ok: true, orderCode: CODE })
    expect([...f.folders.keys()]).toEqual([CODE])
    expect(f.folders.get(CODE)).toEqual(['01-a.stl'])
    expect(f.fetches).toHaveLength(1)
    const { url, options } = f.fetches[0]
    expect(url).toBe('https://w.example/api/internal/file')
    expect(options.method).toBe('post')
    expect(options.contentType).toBe('application/json')
    expect(options.muteHttpExceptions).toBe(true)
    const verified = await verifyEnvelope(SECRET, JSON.parse(options.payload))
    expect(verified).toEqual({ action: 'fileSaved', data: { orderCode: CODE, fileNo: 1, driveUrl: `https://drive/${CODE}`, fileUrl: `https://drive/${CODE}/01-a.stl` },
    })
  })

  it('bad or expired ticket → ok:false, no folder', async () => {
    const msg = 'Phiên gửi file đã hết hạn, vui lòng gửi lại đơn'
    expect(post(await upload({ uploadTicket: 'junk' }))).toEqual({ ok: false, error: msg })
    expect(post(await upload({ fileSize: 4 }))).toEqual({ ok: false, error: msg }) // vé cấp cho size khác
    const old = await makeTicket(SECRET, CODE, 3, Date.now() - 1000 * 1000)
    expect(post(await upload({ uploadTicket: old }))).toEqual({ ok: false, error: msg })
    expect(f.folders.size).toBe(0)
    expect(f.fetches).toHaveLength(0)
  })

  it('missing SHARED_SECRET rejects uploads', async () => {
    const p = await upload()
    delete f.props.SHARED_SECRET
    expect(post(p).ok).toBe(false)
    expect(f.folders.size).toBe(0)
  })

  it('same ticket twice → still 1 folder, 1 file', async () => {
    const p = await upload()
    expect(post(p).ok).toBe(true)
    expect(post(p).ok).toBe(true)
    expect([...f.folders.keys()]).toEqual([CODE])
    expect(f.folders.get(CODE)).toEqual(['01-a.stl'])
  })

  it('oversize base64 → 35MB error', async () => {
    const big = 'A'.repeat(Math.ceil((35 * 1024 * 1024 * 4) / 3) + 8)
    expect(post(await upload({ fileBase64: big }))).toEqual({
      ok: false,
      error: 'File lớn hơn 35MB, vui lòng gửi qua Zalo',
    })
    expect(f.folders.size).toBe(0)
  })

  it('valid ticket but payload size differs from ticket fileSize → rejected, no folder', async () => {
    const res = post(await upload({ fileBase64: Buffer.alloc(10).toString('base64') }))
    expect(res).toEqual({ ok: false, error: 'File không khớp với đơn, vui lòng gửi lại đơn' })
    expect(f.folders.size).toBe(0)
    expect(f.fetches).toHaveLength(0)
  })

  it('Drive failure → ok:false with Zalo message', async () => {
    f.driveFails = true
    expect(post(await upload())).toEqual({
      ok: false,
      error: 'Không lưu được file, vui lòng gửi qua Zalo kèm mã đơn',
    })
  })

  it('callback failure is only logged, upload still succeeds', async () => {
    f.fetchFails = true
    expect(post(await upload())).toEqual({ ok: true, orderCode: CODE })
  })

  it('sanitizes file names', async () => {
    post(await upload({ fileName: 'a/b:c.stl' }))
    expect(f.folders.get(CODE)).toEqual(['01-a_b_c.stl'])
  })
})

describe('Apps Script multi-file', () => {
  const up = async (fileNo: number, over: Record<string, unknown> = {}) => ({
    orderCode: CODE,
    fileNo,
    uploadTicket: await makeFileTicket(SECRET, CODE, fileNo, 3),
    fileName: 'part.stl',
    fileSize: 3,
    fileBase64: 'AQID',
    ...over,
  })

  it('accepts new ticket with fileNo', async () => {
    expect(post(await up(2))).toEqual({ ok: true, orderCode: CODE })
    expect(f.folders.get(CODE)).toEqual(['02-part.stl'])
  })

  it('accepts old ticket without fileNo as file 1', async () => {
    expect(post(await upload())).toEqual({ ok: true, orderCode: CODE })
    expect(f.folders.get(CODE)).toEqual(['01-a.stl'])
  })

  it('rejects new ticket for another fileNo', async () => {
    const msg = 'Phiên gửi file đã hết hạn, vui lòng gửi lại đơn'
    expect(post(await up(2, { uploadTicket: await makeFileTicket(SECRET, CODE, 3, 3) }))).toEqual({ ok: false, error: msg })
    expect(f.folders.size).toBe(0)
  })

  it('rejects fileNo outside integer 0..99', async () => {
    const msg = 'Phiên gửi file đã hết hạn, vui lòng gửi lại đơn'
    for (const bad of [-1, 100, 1.5, '2', null]) {
      const p = await up(2, { fileNo: bad })
      expect(post(p)).toEqual({ ok: false, error: msg })
    }
    expect(f.folders.size).toBe(0)
  })

  it('saves two files with the same name as distinct files', async () => {
    expect(post(await up(1)).ok).toBe(true)
    expect(post(await up(2)).ok).toBe(true)
    expect(f.folders.get(CODE)).toEqual(['01-part.stl', '02-part.stl'])
  })

  it('fileSaved callback carries fileNo and fileUrl', async () => {
    post(await up(2))
    const verified = await verifyEnvelope(SECRET, JSON.parse(f.fetches[0].options.payload))
    expect(verified).toEqual({
      action: 'fileSaved',
      data: { orderCode: CODE, fileNo: 2, driveUrl: `https://drive/${CODE}`, fileUrl: `https://drive/${CODE}/02-part.stl` },
    })
  })

  it('stores plate as 00-ban-in.3mf', async () => {
    expect(post(await up(0, { fileName: 'ban-in.3mf' })).ok).toBe(true)
    expect(f.folders.get(CODE)).toEqual(['00-ban-in.3mf'])
  })

  it('resending an existing name returns that file URL', async () => {
    post(await up(1))
    post(await up(1))
    expect(f.folders.get(CODE)).toEqual(['01-part.stl'])
    const last = await verifyEnvelope(SECRET, JSON.parse(f.fetches[1].options.payload))
    expect((last!.data as { fileUrl: string }).fileUrl).toBe(`https://drive/${CODE}/01-part.stl`)
  })

  it('missing file → Thiếu file', async () => {
    expect(post(await up(1, { fileBase64: '' }))).toEqual({ ok: false, error: 'Thiếu file' })
  })
})

describe('Apps Script envelopes', () => {
  it('notifyStatus with valid envelope → mail to data.to', async () => {
    const env = await signEnvelope(SECRET, 'notifyStatus', { to: 'k@x', subject: 'S', text: 'T' })
    expect(post(env).ok).toBe(true)
    expect(f.mails).toEqual([{ to: 'k@x', subject: 'S', text: 'T' }])
  })

  it('notifyStatus có chữ tiếng Việt → chữ ký khớp Worker (UTF-8), mail được gửi', async () => {
    const data = { to: 'k@x', subject: '[In 3D Trung] Mã đăng nhập quản trị: 123456', text: 'Đơn đang in → xong' }
    const env = await signEnvelope(SECRET, 'notifyStatus', data)
    expect(post(env).ok).toBe(true)
    expect(f.mails).toEqual([data])
  })

  it('notifyStatus có html → gửi MailApp.sendEmail kèm htmlBody', async () => {
    const data = { to: 'k@x', subject: 'S', text: 'Xin chào', html: '<p>Xin chào</p>' }
    const env = await signEnvelope(SECRET, 'notifyStatus', data)
    expect(post(env).ok).toBe(true)
    expect(f.mails[0]).toEqual({ to: 'k@x', subject: 'S', text: 'Xin chào', html: '<p>Xin chào</p>' })
  })

  it('notifyStatus có html rỗng → vẫn gửi plain text không có htmlBody', async () => {
    const data = { to: 'k@x', subject: 'S', text: 'T', html: '' }
    const env = await signEnvelope(SECRET, 'notifyStatus', data)
    expect(post(env).ok).toBe(true)
    expect(f.mails[0]).toEqual({ to: 'k@x', subject: 'S', text: 'T' })
    expect('html' in f.mails[0]).toBe(false)
  })

  it('notifyOwner → mail to OWNER_EMAIL', async () => {
    const env = await signEnvelope(SECRET, 'notifyOwner', { subject: 'S', text: 'T' })
    expect(post(env).ok).toBe(true)
    expect(f.mails).toEqual([{ to: 'o@x', subject: 'S', text: 'T' }])
  })

  it('envelope ts 301 s old → unauthorized, no mail', async () => {
    const env = await signEnvelope(SECRET, 'notifyStatus', { to: 'k@x', subject: 'S', text: 'T' }, Date.now() - 301_000)
    expect(post(env)).toEqual({ ok: false, error: 'unauthorized' })
    expect(f.mails).toHaveLength(0)
  })

  it('tampered data or wrong secret → unauthorized', async () => {
    const env = await signEnvelope(SECRET, 'notifyStatus', { to: 'k@x', subject: 'S', text: 'T' })
    expect(post({ ...env, data: { to: 'evil@x', subject: 'S', text: 'T' } }).error).toBe('unauthorized')
    expect(post(await signEnvelope('other', 'notifyStatus', { to: 'k@x', subject: 'S', text: 'T' })).error).toBe('unauthorized')
    expect(f.mails).toHaveLength(0)
  })

  it('missing SHARED_SECRET → unauthorized', async () => {
    const env = await signEnvelope(SECRET, 'notifyOwner', { subject: 'S', text: 'T' })
    delete f.props.SHARED_SECRET
    expect(post(env).error).toBe('unauthorized')
    expect(f.mails).toHaveLength(0)
  })

  it('unknown action with valid signature → error, no mail', async () => {
    const env = await signEnvelope(SECRET, 'bogus', {})
    expect(post(env).ok).toBe(false)
    expect(f.mails).toHaveLength(0)
  })
})

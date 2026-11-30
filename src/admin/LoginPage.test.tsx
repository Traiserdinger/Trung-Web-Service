import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import * as api from './adminApi.ts'
import { LoginPage } from './LoginPage.tsx'

vi.mock('./adminApi.ts')

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})

// Gõ email rồi bấm gửi mã.
async function sendCode(email = 'a@x.com') {
  const input = screen.getByLabelText('Email quản trị')
  await userEvent.clear(input)
  await userEvent.type(input, email)
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã tới email' }))
}

it("nhập email, bấm 'Gửi mã tới email' → requestCode('a@x.com'), hiện message và ô 'Mã 6 số'", async () => {
  vi.mocked(api.requestCode).mockResolvedValue('Đã gửi mã nếu email hợp lệ')
  render(<LoginPage onLoggedIn={() => {}} />)
  expect(screen.getByRole('heading', { name: 'Đăng nhập quản trị' })).toBeInTheDocument()
  const email = screen.getByLabelText('Email quản trị')
  expect(email).toHaveAttribute('type', 'email')
  expect(email).toHaveAttribute('autocomplete', 'email')
  await sendCode()
  expect(await screen.findByText('Đã gửi mã nếu email hợp lệ')).toBeInTheDocument()
  const input = screen.getByLabelText('Mã 6 số')
  expect(input).toHaveAttribute('inputmode', 'numeric')
  expect(input).toHaveAttribute('autocomplete', 'one-time-code')
  expect(api.requestCode).toHaveBeenCalledTimes(1)
  expect(api.requestCode).toHaveBeenCalledWith('a@x.com')
})

it("nhập mã + 'Đăng nhập' → verifyCode('a@x.com', '123456') → onLoggedIn", async () => {
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  vi.mocked(api.verifyCode).mockResolvedValue()
  const onLoggedIn = vi.fn()
  render(<LoginPage onLoggedIn={onLoggedIn} />)
  await sendCode()
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123456')
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  expect(api.verifyCode).toHaveBeenCalledWith('a@x.com', '123456')
  await vi.waitFor(() => expect(onLoggedIn).toHaveBeenCalledTimes(1))
})

it("email khởi tạo từ localStorage['admin-email']; gửi mã thì ghi nhớ email (đã trim)", async () => {
  localStorage.setItem('admin-email', 'b@y.com')
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  render(<LoginPage onLoggedIn={() => {}} />)
  expect(screen.getByLabelText('Email quản trị')).toHaveValue('b@y.com')
  await sendCode('  C@Z.com ')
  expect(api.requestCode).toHaveBeenCalledWith('C@Z.com')
  expect(localStorage.getItem('admin-email')).toBe('C@Z.com')
})

it('email sai định dạng / trống → báo lỗi, không gọi API', async () => {
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode('khong-phai-email')
  expect(await screen.findByRole('alert')).toHaveTextContent('Email không hợp lệ')
  await userEvent.clear(screen.getByLabelText('Email quản trị'))
  await userEvent.click(screen.getByRole('button', { name: 'Gửi mã tới email' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Email không hợp lệ')
  expect(api.requestCode).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Mã 6 số')).not.toBeInTheDocument()
})

it('verifyCode lỗi → hiện trong role=alert, nút bật lại', async () => {
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  vi.mocked(api.verifyCode).mockRejectedValue(new Error('Mã không đúng hoặc đã hết hạn'))
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode()
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '000000')
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Mã không đúng hoặc đã hết hạn')
  expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeEnabled()
})

it('requestCode ném lỗi mạng → hiện lỗi, nút bật lại', async () => {
  vi.mocked(api.requestCode).mockRejectedValue(new Error('Failed to fetch'))
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode()
  expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch')
  expect(screen.getByRole('button', { name: 'Gửi mã tới email' })).toBeEnabled()
})

it("nhập '123 456' → verifyCode('a@x.com', '123456')", async () => {
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  vi.mocked(api.verifyCode).mockResolvedValue()
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode()
  await userEvent.type(await screen.findByLabelText('Mã 6 số'), '123 456')
  await userEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  expect(api.verifyCode).toHaveBeenCalledWith('a@x.com', '123456')
})

it("'Gửi lại mã' gửi lại cho cùng email", async () => {
  vi.mocked(api.requestCode).mockResolvedValue('ok')
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode()
  await userEvent.click(await screen.findByRole('button', { name: 'Gửi lại mã' }))
  expect(api.requestCode).toHaveBeenCalledTimes(2)
  expect(api.requestCode).toHaveBeenLastCalledWith('a@x.com')
})

it('nút bị khoá khi request đang chờ', async () => {
  vi.mocked(api.requestCode).mockImplementation(() => new Promise(() => {}))
  render(<LoginPage onLoggedIn={() => {}} />)
  await sendCode()
  expect(screen.getByRole('button', { name: 'Gửi mã tới email' })).toBeDisabled()
})

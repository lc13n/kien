import { normalizeAddress, normalizeDeviceId, normalizePhone, riskHash } from './risk-signals';

describe('Tín hiệu chống gian lận (RSK-04)', () => {
  it('chuẩn hóa số điện thoại về 0xxxxxxxxx', () => {
    expect(normalizePhone('0912 345 678')).toBe('0912345678');
    expect(normalizePhone('+84 912-345-678')).toBe('0912345678');
    expect(normalizePhone('84912345678')).toBe('0912345678');
    expect(normalizePhone('12')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });

  it('địa chỉ viết khác nhau (dấu, hoa thường, dấu câu) ra cùng một chuỗi', () => {
    const a = normalizeAddress('20101', '12 Nguyễn Trãi, P. Bến Thành, Quận 1');
    const b = normalizeAddress('20101', '12 nguyen trai p ben thanh quan 1');
    expect(a).toBe(b);
    expect(normalizeAddress('20102', '12 nguyen trai p ben thanh quan 1')).not.toBe(a);
    expect(normalizeAddress(null, 'abc')).toBeNull();
  });

  it('mã thiết bị chỉ nhận chuỗi hợp lệ', () => {
    expect(normalizeDeviceId('3F2504E0-4F89-41D3-9A0C-0305E82C3301')).toBe(
      '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    );
    expect(normalizeDeviceId('abc')).toBeNull();
    expect(normalizeDeviceId('<script>alert(1)</script>')).toBeNull();
    expect(normalizeDeviceId(undefined)).toBeNull();
  });

  it('băm ổn định, khác khóa hoặc khác loại thì khác mã, null giữ null', () => {
    const h = riskHash('k1', 'phone', '0912345678');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(riskHash('k1', 'phone', '0912345678')).toBe(h);
    expect(riskHash('k2', 'phone', '0912345678')).not.toBe(h);
    expect(riskHash('k1', 'device', '0912345678')).not.toBe(h);
    expect(riskHash('k1', 'phone', null)).toBeNull();
  });
});

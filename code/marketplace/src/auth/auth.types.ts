export type RoleCode = 'buyer' | 'seller' | 'moderator' | 'support' | 'risk_officer' | 'sysadmin';

/** Danh tính lấy từ mã truy cập, không bao giờ từ tham số phía gọi (CONSTRAINTS 3.4). */
export interface AuthUser {
  userId: number;
  sub: string;
  roles: RoleCode[];
}

export interface AccessTokenPayload {
  sub: string;
  roles: RoleCode[];
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

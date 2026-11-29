// Hai nhóm kiểm thử: unit (thuần, không cần hạ tầng) và integration (cần PostgreSQL + Redis thật).
const base = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Kiểm tra kiểu chạy riêng bằng `npm run typecheck`; ts-jest chỉ biên dịch cho nhanh.
  transform: { '^.+\\.ts$': ['ts-jest', { diagnostics: false }] },
};
module.exports = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/src/**/*.spec.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/**/*.int-spec.ts'],
      globalSetup: '<rootDir>/test/global-setup.ts',
      setupFilesAfterEnv: ['<rootDir>/test/setup-env.ts'],
    },
  ],
};

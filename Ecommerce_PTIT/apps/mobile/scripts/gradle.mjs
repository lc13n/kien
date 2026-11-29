/** Chạy Gradle của project Android trên cả Windows (gradlew.bat) và macOS/Linux (./gradlew). */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const androidDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android');
const isWindows = process.platform === 'win32';
const gradlew = path.join(androidDir, isWindows ? 'gradlew.bat' : 'gradlew');
const result = spawnSync(isWindows ? `"${gradlew}"` : gradlew, process.argv.slice(2), {
  cwd: androidDir,
  stdio: 'inherit',
  // .bat phải chạy qua cmd; đường dẫn tuyệt đối để không phụ thuộc thư mục hiện tại
  shell: isWindows,
});
process.exit(result.status ?? 1);

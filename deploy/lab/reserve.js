import { statfsSync, statSync } from "node:fs";
import { join } from "node:path";
const disk = statfsSync(process.env.DAY_BACKUP_DIR);
const size = statSync(join(process.env.DAY_DATA, "day.db")).size;
if (disk.bavail * disk.bsize < size * 2 + 2 * 1024 ** 3)
  throw Error("백업 여유 공간 부족. 디스크와 보관 정책을 확인하세요.");

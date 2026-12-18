using System;
using System.Collections.Generic;
using System.Linq;

namespace Daycenter {
    public class Facts {
        public string Edition;
        public int? Build, Cores, Threads, HyperV;
        public bool? X64, Hypervisor, Firmware, Slat, Extensions, Dep, Vmms, Network, Gateway;
        public double? Memory, Available, Size, Free;
    }

    public class Check {
        public string State, Item, Detail;
        public Check(string state, string item, string detail) {
            State = state; Item = item; Detail = detail;
        }
        public override string ToString() { return "[" + State + "] " + Item + "  " + Detail; }
    }

    public class Report {
        public readonly List<Check> Rows = new List<Check>();
        public string Summary {
            get {
                if (Rows.Any(r => r.State == "보류")) return "설치 전 조치 필요";
                if (Rows.Any(r => r.State == "미확인")) return "추가 확인 필요";
                if (Rows.Any(r => r.State == "주의")) return "주의 사항 확인 후 시험";
                return "기본 시험 조건 충족";
            }
        }
        public override string ToString() {
            return "일터 | Windows 사전진단 1.0 · " + Summary + Environment.NewLine +
                String.Join(Environment.NewLine, Rows.Select(r => r.ToString())) +
                Environment.NewLine + "내부 시험 기준 · 외부 접속 및 보안 정책은 별도 확인";
        }
        void Add(string item, bool? good, string detail, string bad = "보류") {
            Rows.Add(new Check(!good.HasValue ? "미확인" : good.Value ? "정상" : bad, item, detail));
        }
        static string Gb(double? value) { return value.HasValue ? (Math.Floor(value.Value*10)/10).ToString("0.0") + " GB" : "미확인"; }
        static string Yes(bool? value) { return !value.HasValue ? "미확인" : value.Value ? "예" : "아니요"; }
        static string Count(int? value) { return value.HasValue ? value.Value.ToString() : "미확인"; }
        public Report(Facts f) {
            bool? edition = null;
            if (!String.IsNullOrEmpty(f.Edition)) {
                if (new [] {"Professional","ProfessionalN","ProfessionalEducation","ProfessionalEducationN",
                    "ProfessionalWorkstation","ProfessionalWorkstationN","Enterprise","EnterpriseN","EnterpriseS",
                    "Education","EducationN"}.Contains(f.Edition)) edition = true;
                else if (f.Edition.StartsWith("Core")) edition = false;
            }
            bool? build = f.Build.HasValue ? (bool?)(f.Build >= 22000) : null;
            Add("Windows 11", edition & build & f.X64, (f.Edition ?? "미확인") +
                " · 빌드 " + Count(f.Build) + " · x64 " + Yes(f.X64) + " · Pro 이상 권장");
            Add("CPU", f.Threads.HasValue ? (bool?)(f.Threads >= 4) : null,
                Count(f.Cores) + "코어 / 논리 프로세서 " + Count(f.Threads) + "개 · 시험용 4 vCPU 계획");
            Add("메모리", f.Available.HasValue ? (bool?)(f.Available >= 10) : null,
                "총 " + Gb(f.Memory) + " · 현재 사용 가능 " + Gb(f.Available) + " · 목표 10 GB 이상");
            Add("C 드라이브", f.Free.HasValue ? (bool?)(f.Free >= 55) : null,
                "총 " + Gb(f.Size) + " · 여유 " + Gb(f.Free) + " · 시험 전 55 GB 이상 확보");
            if (f.Free.HasValue && f.Free >= 55)
                Add("저장 여유", f.Free >= 100, "장기 운영 전 백업 보관량과 별도 저장장치 검토", "주의");
            // A running hypervisor can mask processor feature flags, including under VBS.
            if (f.Hypervisor == true)
                Add("가상화", true, "하이퍼바이저 실행 중 · Hyper-V 기능 설치 여부는 별도 확인");
            else {
                Add("펌웨어 가상화", f.Firmware, "활성화 " + Yes(f.Firmware) + " · 작업 관리자 CPU 화면과 대조");
                Add("CPU 가상화 기능", f.Slat & f.Extensions & f.Dep, "SLAT " + Yes(f.Slat) +
                    " · VM 확장 " + Yes(f.Extensions) + " · DEP " + Yes(f.Dep));
            }
            bool? feature = f.HyperV == 1 ? (bool?)true : f.HyperV == 2 || f.HyperV == 3 ? (bool?)false : null;
            Add("Hyper-V", feature, feature == true ? "플랫폼 기능 사용 중" : feature == false ?
                "플랫폼 기능 꺼짐 또는 미설치 · 설치 단계에서 검토" : "Windows 기능 켜기/끄기에서 플랫폼 상태 확인");
            Add("가상 머신 관리", f.Vmms, f.Vmms == true ? "관리 서비스 실행 중" :
                f.Vmms == false ? "관리 서비스 중지 또는 미설치" : "관리 서비스 상태 확인 필요");
            Add("네트워크", f.Network & f.Gateway, "IPv4 연결 " + Yes(f.Network) +
                " · 기본 게이트웨이 " + Yes(f.Gateway) + " · 외부 통신 시험 제외", "주의");
        }
    }
}

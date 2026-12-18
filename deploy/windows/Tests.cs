using System;
using System.Linq;
using Daycenter;

class Tests {
    static Facts Sample() {
        return new Facts {
            Edition = "Professional", Build = 26300, X64 = true, Cores = 10, Threads = 16,
            Memory = 32, Available = 12.6, Size = 466, Free = 55,
            Firmware = true, Slat = true, Extensions = true, Dep = true, Hypervisor = false,
            HyperV = 1, Vmms = true, Network = true, Gateway = true
        };
    }
    static int passed;
    static void Expect(bool ok) {
        if (!ok) throw new Exception("Failed at case " + (passed + 1));
        passed++;
    }
    static string State(Facts f,string key) { return new Report(f).Rows.Single(x => x.Item==key).State; }
    static void Main() {
        var f = Sample();
        Expect(new Report(f).Summary == "주의 사항 확인 후 시험");
        f.Free = 51;
        Expect(State(f,"C 드라이브") == "보류");
        f.Free = 54.99;
        Expect(State(f,"C 드라이브") == "보류");
        f.Free = 120;
        Expect(new Report(f).Summary == "기본 시험 조건 충족");
        f.Edition = "Core";
        Expect(State(f,"Windows 11") == "보류");
        f = Sample(); f.Build = 19045;
        Expect(State(f,"Windows 11") == "보류");
        f = Sample(); f.Available = 9.5;
        Expect(State(f,"메모리") == "보류");
        f = Sample(); f.Firmware = false;
        Expect(State(f,"펌웨어 가상화") == "보류");
        f.Hypervisor = true; f.HyperV = 2;
        Expect(State(f,"가상화") == "정상" && State(f,"Hyper-V") == "보류");
        f.HyperV = null; f.Vmms = null;
        Expect(new Report(f).Summary == "추가 확인 필요");
        f = Sample(); f.Network = false; f.Gateway = false;
        Expect(State(f,"네트워크") == "주의");
        f = Sample(); f.Slat = false;
        Expect(State(f,"CPU 가상화 기능") == "보류");
        Expect(new Report(new Facts()).Rows.All(x=>x.State == "미확인"));
        Console.WriteLine("Passed " + passed + " diagnostic cases");
    }
}

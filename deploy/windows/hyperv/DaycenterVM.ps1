#requires -Version 5.1
# Local-only Hyper-V preparation. No restart, VM boot or network provisioning.
[CmdletBinding(SupportsShouldProcess)]
param()

function Get-DaycenterPlan {
    param($Features, $Service, $HostActive, $Existing, $FreeDisk, $FreeMemory, $Threads, $Pending)
    if ($Pending -or @($Features | Where-Object { $_ -like '*Pending' }).Count) { return 'Restart' }
    if (@($Features).Count -ne 5 -or @($Features | Where-Object { $_ -notin @('Enabled','Disabled','DisabledWithPayloadRemoved') }).Count) { return 'Unknown' }
    if (@($Features | Where-Object { $_ -ne 'Enabled' }).Count) { return 'Enable' }
    if ($Service -ne 'Running' -or $HostActive -ne $true) { return 'Service' }
    if ($Existing) { return 'Existing' }
    if ($FreeDisk -lt 55GB -or $FreeMemory -lt 10GB -or $Threads -lt 4) { return 'Capacity' }
    return 'Create'
}

function Invoke-DaycenterSetup {
    [CmdletBinding(SupportsShouldProcess)]
    param()
    $ErrorActionPreference = 'Stop'
    $name = 'Daycenter-Lab'
    $root = 'C:\ProgramData\Microsoft\Windows\Hyper-V'
    $dir = Join-Path $root $name
    $disk = Join-Path $dir 'Ubuntu.vhdx'
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Windows 기능 조회에 관리자 권한이 필요합니다. 회사 승인을 확인한 뒤 Start.cmd를 관리자 권한으로 실행하세요.'
    }
    if (-not [Environment]::Is64BitProcess -or $env:SystemDrive -ne 'C:' -or $env:ProgramData -ne 'C:\ProgramData') {
        throw '이 도구는 C 드라이브 기본 경로와 64비트 Windows PowerShell을 사용합니다.'
    }
    $os = Get-CimInstance Win32_OperatingSystem
    $pc = Get-CimInstance Win32_ComputerSystem
    if ($os.ProductType -ne 1 -or [int]$os.BuildNumber -lt 22000) { throw 'Windows 11에서 실행하세요.' }
    $pending = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or
        (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')
    $features = @('Microsoft-Hyper-V-All','Microsoft-Hyper-V','Microsoft-Hyper-V-Hypervisor','Microsoft-Hyper-V-Services','Microsoft-Hyper-V-Management-PowerShell')
    $states = foreach ($item in $features) {
        $state = [string](Get-WindowsOptionalFeature -Online -FeatureName $item).State
        Write-Host "$item  $state"
        $state
    }
    $service = Get-Service -Name vmms -ErrorAction SilentlyContinue
    $existing = Test-Path -LiteralPath $dir
    if ($service.Status -eq 'Running' -and $states[-1] -eq 'Enabled') {
        $existing = $existing -or (@(Get-VM | Where-Object { $_.Name -eq $name }).Count -gt 0)
    }
    $space = [IO.DriveInfo]::new('C:\').AvailableFreeSpace
    $memory = [long]$os.FreePhysicalMemory * 1KB
    Write-Host ('C 여유 {0:N1} GB / 가용 메모리 {1:N1} GB / VMMS {2}' -f ($space/1GB), ($memory/1GB), $service.Status)
    $plan = Get-DaycenterPlan $states $service.Status $pc.HypervisorPresent $existing $space $memory $pc.NumberOfLogicalProcessors $pending
    switch ($plan) {
        'Restart' { Write-Host '재부팅 대기 상태입니다. 업무를 저장하고 직접 다시 시작한 뒤 재실행하세요.'; return }
        'Unknown' { throw '기능 상태를 판정할 수 없습니다. Windows 기능 화면을 확인하세요.' }
        'Service' { throw 'Hyper-V 또는 가상 머신 관리 서비스가 실행 중이 아닙니다. 재부팅 후에도 같으면 전산 담당자에게 확인하세요.' }
        'Existing' { Write-Host '같은 이름의 가상 머신 또는 폴더가 있습니다. 덮어쓰지 않습니다. Hyper-V 관리자에서 확인하세요.'; return }
        'Capacity' { throw '시험 기준은 디스크 여유 55 GB, 사용 가능 메모리 10 GB, 논리 프로세서 4개 이상입니다.' }
        'Enable' {
            Write-Host 'Hyper-V 플랫폼과 관리 도구를 활성화합니다. Windows가 기본 가상 네트워크를 추가할 수 있습니다.'
            Write-Host '업무를 저장하고 사내 정책상 허용된 경우에만 진행하세요. 자동 재부팅은 하지 않습니다.'
            if ($PSCmdlet.ShouldProcess('Windows 11','Hyper-V 활성화') -and (Read-Host '진행하려면 ENABLE 입력, 취소는 Enter') -ceq 'ENABLE') {
                $missing = @(for ($i = 0; $i -lt $features.Count; $i++) {
                    if ($states[$i] -ne 'Enabled') { $features[$i] }
                })
                Enable-WindowsOptionalFeature -Online -FeatureName $missing -All -NoRestart -ErrorAction Stop | Out-Null
                Write-Host '기능 활성화를 요청했습니다. 작업을 저장하고 Windows를 직접 다시 시작한 뒤 Start.cmd를 다시 실행하세요.'
            }
            return
        }
        'Create' {
            foreach ($path in @('C:\ProgramData','C:\ProgramData\Microsoft','C:\ProgramData\Microsoft\Windows',$root)) {
                $folder = Get-Item -LiteralPath $path -Force
                if (-not $folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                    throw '가상 머신 저장 경로를 확인하세요.'
                }
            }
            Write-Host "시험 VM $name / 2세대 / 4 vCPU / 6 GB / 동적 디스크 최대 25 GB / 네트워크 미연결"
            Write-Host "가상 디스크 위치 $disk"
            if ($PSCmdlet.ShouldProcess($name,'격리된 가상 머신 생성') -and (Read-Host '진행하려면 CREATE 입력, 취소는 Enter') -ceq 'CREATE') {
                New-Item -ItemType Directory -Path $dir | Out-Null
                try {
                    $vm = New-VM -Name $name -Generation 2 -Path $dir -MemoryStartupBytes 6GB -NewVHDPath $disk -NewVHDSizeBytes 25GB
                    Set-VM -VM $vm -ProcessorCount 4 -AutomaticCheckpointsEnabled $false -AutomaticStartAction Nothing
                    Set-VMFirmware -VM $vm -EnableSecureBoot On -SecureBootTemplate MicrosoftUEFICertificateAuthority
                    $actual = Get-VM -Id $vm.Id
                    $vhd = Get-VHD -Path $disk
                    $connected = @(Get-VMNetworkAdapter -VM $actual | Where-Object { $_.SwitchName })
                    if ($actual.State -ne 'Off' -or $actual.Generation -ne 2 -or $actual.ProcessorCount -ne 4 -or
                        $actual.MemoryStartup -ne 6GB -or $actual.AutomaticCheckpointsEnabled -or
                        $vhd.Size -ne 25GB -or $vhd.VhdType -ne 'Dynamic' -or $connected.Count -gt 0) {
                        throw '생성된 가상 머신 설정이 계획과 다릅니다.'
                    }
                    Write-Host '시험 VM 생성 및 확인 완료. 전원 꺼짐, 네트워크 미연결, Ubuntu 설치 전입니다.'
                } catch {
                    Write-Warning '일부 파일이나 VM이 남아 있을 수 있습니다. 자동 삭제하지 않습니다. 시작하지 말고 상태를 확인하세요.'
                    throw
                }
            }
        }
    }
}

if ($MyInvocation.InvocationName -ne '.') {
    try { Invoke-DaycenterSetup -WhatIf:$WhatIfPreference }
    catch { Write-Host ('중단 · ' + $_.Exception.Message) -ForegroundColor Yellow; exit 1 }
}

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\DaycenterVM.ps1"
$ok = @('Enabled') * 5
$off = @('Disabled') * 5
$cases = @(
    @('Enable',$off,$null,$true,$false,102GB,12GB,16,$false),
    @('Restart',$off,$null,$true,$false,102GB,12GB,16,$true),
    @('Restart',($ok[0..3] + 'EnablePending'),'Running',$true,$false,102GB,12GB,16,$false),
    @('Unknown',@('Enabled'),'Running',$true,$false,102GB,12GB,16,$false),
    @('Service',$ok,$null,$true,$false,102GB,12GB,16,$false),
    @('Service',$ok,'Running',$false,$false,102GB,12GB,16,$false),
    @('Existing',$ok,'Running',$true,$true,102GB,12GB,16,$false),
    @('Capacity',$ok,'Running',$true,$false,51GB,12GB,16,$false),
    @('Capacity',$ok,'Running',$true,$false,102GB,9GB,16,$false),
    @('Capacity',$ok,'Running',$true,$false,102GB,12GB,2,$false),
    @('Create',$ok,'Running',$true,$false,55GB,10GB,4,$false)
)
foreach ($case in $cases) {
    $values = $case[1..8]
    $result = Get-DaycenterPlan @values
    if ($result -ne $case[0]) { throw "Expected $($case[0]), received $result" }
}
Write-Host "Passed $($cases.Count) plan tests"

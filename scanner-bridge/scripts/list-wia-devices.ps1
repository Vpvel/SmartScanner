# List connected Windows WIA scanner devices for SmartScanner bridge diagnostics.
try {
  $device_manager = New-Object -ComObject WIA.DeviceManager
  Write-Output ("DEVICE_COUNT=" + $device_manager.DeviceInfos.Count)
  for ($index = 1; $index -le $device_manager.DeviceInfos.Count; $index++) {
    $device_info = $device_manager.DeviceInfos.Item($index)
    $device_name = $device_info.Properties.Item("Name").Value
    $device_id = $device_info.DeviceID
    $device_type = $device_info.Type
    Write-Output ("DEVICE|" + $device_id + "|" + $device_name + "|" + $device_type)
  }
}
catch {
  Write-Output ("WIA_ERROR=" + $_.Exception.Message)
  exit 1
}

# Perform a single flatbed WIA scan and save the image to the given output path.
# Uses direct item transfer with safe property casting, then CommonDialog fallback.
param(
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [string]$DeviceId = "",
  [int]$Dpi = 300,
  [int]$Intent = 1,
  [string]$Format = "PNG"
)

$ErrorActionPreference = "Stop"

function Get-WiaFormatId([string]$format_name) {
  switch ($format_name.ToUpperInvariant()) {
    "JPEG" { return "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}" }
    "BMP" { return "{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}" }
    "TIFF" { return "{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}" }
    default { return "{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}" } # PNG
  }
}

function Set-WiaPropertySafe($wia_properties, [int]$property_id, $property_value) {
  try {
    $property_item = $wia_properties.Item($property_id)
    if ($null -eq $property_item) {
      return $false
    }
    # WIA often rejects wrong CLR types — cast according to property type
    switch ([int]$property_item.Type) {
      1 { $property_item.Value = [bool]$property_value }
      2 { $property_item.Value = [byte]$property_value }
      3 { $property_item.Value = [int16]$property_value }
      4 { $property_item.Value = [int]$property_value }
      5 { $property_item.Value = [int64]$property_value }
      6 { $property_item.Value = [single]$property_value }
      7 { $property_item.Value = [double]$property_value }
      default { $property_item.Value = $property_value }
    }
    return $true
  }
  catch {
    return $false
  }
}

function Convert-WiaImage($image_file, [string]$format_id) {
  if ($image_file.FormatID -eq $format_id) {
    return $image_file
  }
  $image_process = New-Object -ComObject WIA.ImageProcess
  $image_process.Filters.Add($image_process.FilterInfos.Item("Convert").FilterID)
  $image_process.Filters.Item(1).Properties.Item("FormatID").Value = $format_id
  return $image_process.Apply($image_file)
}

try {
  $device_manager = New-Object -ComObject WIA.DeviceManager
  if ($device_manager.DeviceInfos.Count -lt 1) {
    throw "No WIA scanner devices were found."
  }

  $selected_info = $null
  for ($index = 1; $index -le $device_manager.DeviceInfos.Count; $index++) {
    $candidate = $device_manager.DeviceInfos.Item($index)
    # Prefer classic scanner type 1 when DeviceId is empty
    if (-not [string]::IsNullOrWhiteSpace($DeviceId)) {
      if ($candidate.DeviceID -eq $DeviceId) {
        $selected_info = $candidate
        break
      }
    }
    elseif ([int]$candidate.Type -eq 1) {
      $selected_info = $candidate
      break
    }
  }

  if ($null -eq $selected_info -and [string]::IsNullOrWhiteSpace($DeviceId)) {
    $selected_info = $device_manager.DeviceInfos.Item(1)
  }

  if ($null -eq $selected_info) {
    throw "Requested scanner device was not found."
  }

  $format_id = Get-WiaFormatId $Format
  $image_file = $null
  $scan_mode = "direct"

  try {
    $device = $selected_info.Connect()
    $item = $device.Items.Item(1)

    # Horizontal / vertical resolution and intent (best-effort)
    [void](Set-WiaPropertySafe $item.Properties 6147 $Dpi)
    [void](Set-WiaPropertySafe $item.Properties 6148 $Dpi)
    [void](Set-WiaPropertySafe $item.Properties 6146 $Intent)

    $image_file = $item.Transfer()
  }
  catch {
    # Fallback: Windows CommonDialog acquire (works on many flatbeds)
    $scan_mode = "common_dialog"
    $common_dialog = New-Object -ComObject WIA.CommonDialog
    $image_file = $common_dialog.ShowAcquireImage(
      1,          # ScannerDeviceType
      $Intent,    # Intent
      0,          # Bias
      $format_id, # FormatID
      $false,     # AlwaysSelectDevice
      $false,     # UseCommonUI (unattended bridge mode)
      $false      # CancelError
    )
    if ($null -eq $image_file) {
      throw ("Direct transfer failed (" + $_.Exception.Message + ") and CommonDialog returned no image.")
    }
  }

  $image_file = Convert-WiaImage $image_file $format_id

  $output_directory = Split-Path -Parent $OutputPath
  if (-not [string]::IsNullOrWhiteSpace($output_directory) -and -not (Test-Path $output_directory)) {
    New-Item -ItemType Directory -Path $output_directory | Out-Null
  }
  if (Test-Path $OutputPath) {
    Remove-Item -Force $OutputPath
  }

  $image_file.SaveFile($OutputPath)
  Write-Output ("SCAN_OK|" + $OutputPath + "|" + $scan_mode)
}
catch {
  Write-Output ("SCAN_ERROR|" + $_.Exception.Message)
  exit 1
}

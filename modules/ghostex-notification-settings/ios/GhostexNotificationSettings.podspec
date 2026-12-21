Pod::Spec.new do |s|
  s.name           = 'GhostexNotificationSettings'
  s.version        = '1.0.0'
  s.summary        = 'Ghostex iOS in-app notification settings bridge'
  s.description    = 'Expo local module that forwards iOS UNUserNotificationCenterDelegate openSettingsFor: callbacks to Ghostex Settings > Notifications.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.license        = { :type => 'GPL-3.0' }
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'

  s.source_files = ['GhostexNotificationSettingsModule.swift']
  s.frameworks = 'UserNotifications'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }
end

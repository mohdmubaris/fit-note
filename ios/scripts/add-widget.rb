# Adds the widget extension (WidgetKit: home-screen + Lock Screen widgets, Live Activity, iOS 18 controls)
# and Fit Note's native plugin files to the Xcode project. Runs on the GitHub Mac before building (the
# project lives on Windows, so it is edited here with the `xcodeproj` gem instead of in Xcode).
# Safe to run more than once.
#
#   ruby ios/scripts/add-widget.rb                  # default: no HealthKit capability (unsigned / sideloaded builds)
#   FIT_HEALTHKIT=1 ruby ios/scripts/add-widget.rb  # signs the app with App/App.health.entitlements (needs the
#   FIT_TEAM_ID=ABCDE12345                          # App Store build: automatic signing with this Apple team
#                                                   # HealthKit capability on the Apple Developer account)
require 'xcodeproj'

project_path = File.expand_path('../App/App.xcodeproj', __dir__)
project = Xcodeproj::Project.open(project_path)
app = project.targets.find { |t| t.name == 'App' } or abort('App target not found')

if project.targets.any? { |t| t.name == 'FitWidget' }
  puts 'Widget already added'
  exit 0
end

healthkit = %w[1 true yes].include?(ENV['FIT_HEALTHKIT'].to_s.downcase)

# 1) native plugins + view controller in the app target
app_group = project.main_group.children.find { |g| g.respond_to?(:path) && g.path == 'App' && g.isa == 'PBXGroup' } or abort('App group not found')
%w[MainViewController.swift FitWidgetsPlugin.swift FitIntents.swift FitHealthPlugin.swift FitStepsPlugin.swift FitAuthPlugin.swift].each do |name|
  next if app_group.files.any? { |f| f.path == name }
  ref = app_group.new_reference(name)
  app.source_build_phase.add_file_reference(ref)
end
# Apple privacy manifest (required: no tracking, what is collected, why UserDefaults is used)
unless app_group.files.any? { |f| f.path == 'PrivacyInfo.xcprivacy' }
  app.resources_build_phase.add_file_reference(app_group.new_reference('PrivacyInfo.xcprivacy'))
end
%w[App.entitlements App.health.entitlements].each do |name|
  app_group.new_reference(name) unless app_group.files.any? { |f| f.path == name }
end

# notification tones (iOS plays only sounds inside the app bundle)
tone_files = Dir.glob(File.expand_path('../App/App/tones/*.{wav,caf,aiff,aif,m4a}', __dir__)).sort
unless tone_files.empty?
  tones = app_group.new_group('tones', 'tones')
  tone_files.each do |path|
    app.resources_build_phase.add_file_reference(tones.new_reference(File.basename(path)))
  end
end
team = ENV['FIT_TEAM_ID'].to_s.strip
abort('FIT_TEAM_ID must be a 10-character Apple team ID') unless team.empty? || team.match?(/A[A-Z0-9]{10}z/)
# a signed App Store build is for iPhone only (the app also runs on iPad, in iPhone mode)
sign = lambda do |s|
  next if team.empty?
  s['DEVELOPMENT_TEAM'] = team
  s['CODE_SIGN_STYLE'] = 'Automatic'
  s['CODE_SIGN_IDENTITY'] = 'Apple Development'
  s['TARGETED_DEVICE_FAMILY'] = '1'
end
app.build_configurations.each do |c|
  c.build_settings['CODE_SIGN_ENTITLEMENTS'] = healthkit ? 'App/App.health.entitlements' : 'App/App.entitlements'
  sign.call(c.build_settings)
end

# 2) the widget extension
version = app.build_configurations.first.build_settings['MARKETING_VERSION'] || '1.0'
build = app.build_configurations.first.build_settings['CURRENT_PROJECT_VERSION'] || '1'
ext = project.new_target(:app_extension, 'FitWidget', :ios, '16.0', nil, :swift)
group = project.main_group.new_group('FitWidget', 'FitWidget')
# every Swift file in ios/App/FitWidget belongs to the extension (FitWidget.swift, FitModel.swift, FitLive.swift, ...)
widget_names = Dir.glob(File.expand_path('../App/FitWidget/*.swift', __dir__)).map { |path| File.basename(path) }.sort
%w[FitWidget.swift FitShared.swift].each do |name|
  abort("ios/App/FitWidget/#{name} not found") unless widget_names.include?(name)
end
widget_refs = widget_names.map { |name| group.new_reference(name) }
ext.add_file_references(widget_refs)
# App Group lookup, action queue, Live Activity attributes and the button intents: used by both targets
shared_ref = widget_refs[widget_names.index('FitShared.swift')]
app.source_build_phase.add_file_reference(shared_ref)
group.new_reference('Info.plist')
ext.resources_build_phase.add_file_reference(group.new_reference('PrivacyInfo.xcprivacy'))
group.new_reference('FitWidget.entitlements')
ext.add_system_framework('WidgetKit')
ext.add_system_framework('SwiftUI')
# widget buttons and Control Center buttons are App Intents: linking the framework by name makes sure
# Xcode writes their metadata into the extension
ext.add_system_framework('AppIntents')
ext.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.fitnoteapp.app.FitWidget'
  s['PRODUCT_NAME'] = '$(TARGET_NAME)'
  s['INFOPLIST_FILE'] = 'FitWidget/Info.plist'
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['CODE_SIGN_ENTITLEMENTS'] = 'FitWidget/FitWidget.entitlements'
  s['SWIFT_VERSION'] = '5.0'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '16.0'
  s['SKIP_INSTALL'] = 'YES'
  s['MARKETING_VERSION'] = version
  s['CURRENT_PROJECT_VERSION'] = build
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  sign.call(s)
end

# 3) build it with the app and put it inside App.app/PlugIns
app.add_dependency(ext)
embed = app.new_copy_files_build_phase('Embed Foundation Extensions')
embed.symbol_dst_subfolder_spec = :plug_ins
embed.add_file_reference(ext.product_reference, true).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

project.save
puts "Added FitWidget extension (v#{version} build #{build}, HealthKit capability: #{healthkit ? 'on' : 'off'}, signing: #{team.empty? ? 'none' : 'team ' + team})"
puts "Widget sources: #{widget_names.join(', ')}"

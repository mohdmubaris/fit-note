import UIKit
import Capacitor

/// The app's web view controller, plus Fit Note's own native plugins.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(FitWidgetsPlugin())
        bridge?.registerPluginInstance(FitHealthPlugin())
        bridge?.registerPluginInstance(FitStepsPlugin())
        bridge?.registerPluginInstance(FitAuthPlugin())
    }
}

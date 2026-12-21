package expo.modules.kotlin.viewevent
class EventDispatcher {
  operator fun getValue(v:Any,p:kotlin.reflect.KProperty<*>) = { _:Map<String,String> -> expo.modules.ghostexnative.menus++ }
}

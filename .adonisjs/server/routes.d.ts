import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_invitations.reissue': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
    'admin_users.update_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.disable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.enable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_invitations.reissue': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.update_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.disable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin_users.enable': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}
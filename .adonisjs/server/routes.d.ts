import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'local_files.upload': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'uploads.store': { paramsTuple?: []; params?: {} }
    'uploads.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.retry': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'local_files.read': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'auth.show_sign_in': { paramsTuple?: []; params?: {} }
    'auth.show_invitation': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'auth.redirect': { paramsTuple?: []; params?: {} }
    'auth.callback': { paramsTuple?: []; params?: {} }
    'messages.index': { paramsTuple?: []; params?: {} }
    'profile.show': { paramsTuple?: []; params?: {} }
    'messages.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.audio': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'uploads.show': { paramsTuple?: []; params?: {} }
    'admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin_users.index': { paramsTuple?: []; params?: {} }
  }
  PUT: {
    'local_files.upload': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
  }
  POST: {
    'auth.sign_out': { paramsTuple?: []; params?: {} }
    'profile.update': { paramsTuple?: []; params?: {} }
    'uploads.store': { paramsTuple?: []; params?: {} }
    'uploads.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'messages.retry': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
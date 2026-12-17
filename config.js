/* Configuração – CHAMADA DOS TERCEIROS (Obra 1312). App SEPARADO dos apps de Parte Diária.
   google_client_id: o mesmo "ID do cliente" dos outros apps (o endereço github.io é o mesmo). Não é senha nem chave secreta.
     Em branco = MODO TESTE (entra tocando no nome; não use em obra).
   nuvem_url: endereço /exec do Google Apps Script NOVO da chamada (pasta CHAMADA_NUVEM).
     NUNCA cole aqui o endereço da nuvem do consórcio nem o da BLBW.
   contato_admin: aparece para quem pede acesso. */
'use strict';
const CONFIG_LOGIN = Object.freeze({
  google_client_id: '192378484866-sl94fa7r7nm7q9t83o0jv28g7i7mb69m.apps.googleusercontent.com',
  dominio: '',
  contato_admin: 'Wellington Soares Santos Filho – Planejamento e Custos',
  nuvem_url: '',
});
